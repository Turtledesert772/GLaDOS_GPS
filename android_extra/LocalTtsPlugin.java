package fr.nyx0r.gladosgps;

import android.content.Context;
import android.content.res.AssetManager;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.k2fsa.sherpa.onnx.GeneratedAudio;
import com.k2fsa.sherpa.onnx.OfflineTts;
import com.k2fsa.sherpa.onnx.OfflineTtsConfig;
import com.k2fsa.sherpa.onnx.OfflineTtsKokoroModelConfig;
import com.k2fsa.sherpa.onnx.OfflineTtsModelConfig;
import com.k2fsa.sherpa.onnx.OfflineTtsVitsModelConfig;
import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.FileInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Voix embarquée : Kokoro (sherpa-onnx), hors ligne, français et anglais.
 * Le modèle voyage dans l'APK (assets/kokoro) et est copié une fois dans le stockage de l'appli.
 */
@CapacitorPlugin(name = "LocalTts")
public class LocalTtsPlugin extends Plugin {
    private volatile int rate = 24000; // fréquence du moteur chargé (Kokoro 24000 Hz, GLaDOS 22050 Hz)
    private final ExecutorService exec = Executors.newSingleThreadExecutor();
    private volatile int gen = 0;
    private volatile AudioTrack current;
    private OfflineTts tts;
    private String ttsKey;

    // Temps de calcul observé par caractère (secondes) : décide quand démarrer la lecture sans risquer de manquer de son.
    private volatile double secPerChar = 0.09;
    private static final int CACHE_MAX_FILES = 600;
    private static final long CACHE_MAX_BYTES = 60L * 1024 * 1024;

    @PluginMethod
    public void warmup(PluginCall call) {
        final String lang = call.getString("lang", "fr");
        final String engine = call.getString("engine", "glados");
        exec.execute(() -> {
            try {
                ensureEngine(engine, lang);
                JSObject r = new JSObject();
                r.put("ready", true);
                call.resolve(r);
            } catch (Throwable t) {
                call.reject(String.valueOf(t.getMessage()));
            }
        });
    }

    /**
     * Lecture par morceaux : la première phrase part dès qu'elle est prête, la suivante se prépare pendant ce temps.
     * Chaque morceau est gardé sur disque (cache) : une phrase déjà entendue se rejoue sans recalcul ni chargement du modèle.
     */
    @PluginMethod
    public void speak(PluginCall call) {
        final String text = call.getString("text");
        final String lang = call.getString("lang", "fr");
        final String engine = call.getString("engine", "glados");
        final int speaker = call.getInt("speaker", "fr".equals(lang) ? 30 : 6);
        final float speed = call.getFloat("speed", 1.0f);
        final boolean robot = call.getBoolean("robot", true);
        if (text == null || text.trim().isEmpty()) {
            call.resolve();
            return;
        }
        final int my = ++gen; // annule toute lecture précédente
        stopTrack();
        exec.execute(() -> {
            AudioManager am = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
            AudioFocusRequest focus = null;
            // Lecteur : joue les morceaux un par un, chacun sur sa propre piste statique (la méthode qui marche sur ce
            // téléphone : une piste en flux se bloquait après quelques centaines de ms). Ici on calcule pendant qu'on joue.
            final LinkedBlockingQueue<Object> queue = new LinkedBlockingQueue<>();
            final Object END = new Object();
            final Throwable[] playErr = new Throwable[1];
            Thread player = null;
            List<Pcm> ready = new ArrayList<>();
            double readySec = 0;
            boolean started = false;
            try {
                List<String> parts = chunks(text);
                for (int i = 0; i < parts.size() && my == gen; i++) {
                    Pcm pcm = fetchChunk(parts.get(i), engine, lang, speaker, speed, robot, my);
                    if (pcm == null || my != gen) break;
                    if (!started) {
                        ready.add(pcm);
                        readySec += (double) pcm.s.length / pcm.rate;
                        // On ne démarre que si la suite se calcule plus vite qu'on ne la joue : sinon, des trous entre les morceaux.
                        double needSec = 0;
                        for (int j = i + 1; j < parts.size(); j++) {
                            if (!isCached(parts.get(j), engine, lang, speaker, speed, robot)) needSec += parts.get(j).length() * secPerChar;
                        }
                        if (i < parts.size() - 1 && readySec < needSec * 1.15) continue;
                        started = true;
                        AudioAttributes attrs = navAttrs();
                        focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK).setAudioAttributes(attrs).build();
                        am.requestAudioFocus(focus);
                        queue.addAll(ready);
                        ready.clear();
                        player = new Thread(() -> {
                            try {
                                while (my == gen) {
                                    Object o = queue.poll(200, TimeUnit.MILLISECONDS);
                                    if (o == null) continue;
                                    if (o == END) break;
                                    playStatic((Pcm) o, my);
                                }
                            } catch (Throwable t) {
                                playErr[0] = t;
                            }
                        }, "tts-player");
                        player.start();
                    } else {
                        queue.add(pcm);
                    }
                }
                queue.add(END);
                if (player != null) player.join();
                if (playErr[0] != null) throw playErr[0];
                call.resolve();
            } catch (Throwable t) {
                call.reject(String.valueOf(t.getMessage()));
            } finally {
                if (player != null && player.isAlive()) { queue.add(END); }
                if (focus != null) am.abandonAudioFocusRequest(focus);
            }
        });
    }

    /** Un morceau sur une piste statique : lecture complète, puis libération. */
    private void playStatic(Pcm pcm, int my) throws Exception {
        AudioTrack t = new AudioTrack.Builder()
            .setAudioAttributes(navAttrs())
            .setAudioFormat(new AudioFormat.Builder()
                .setEncoding(AudioFormat.ENCODING_PCM_FLOAT)
                .setSampleRate(pcm.rate)
                .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                .build())
            .setBufferSizeInBytes(pcm.s.length * 4)
            .setTransferMode(AudioTrack.MODE_STATIC)
            .build();
        try {
            t.write(pcm.s, 0, pcm.s.length, AudioTrack.WRITE_BLOCKING);
            current = t;
            t.play();
            long deadline = System.currentTimeMillis() + (pcm.s.length * 1000L / pcm.rate) + 2000;
            while (my == gen && t.getPlaybackHeadPosition() < pcm.s.length && System.currentTimeMillis() < deadline) {
                Thread.sleep(30);
            }
        } finally {
            current = null;
            try { t.stop(); } catch (Exception ignored) { }
            t.release();
        }
    }

    private static AudioAttributes navAttrs() {
        return new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .build();
    }

    /** Prépare des phrases à l'avance (cache seulement, sans les jouer). Abandonné si une lecture démarre entre-temps. */
    @PluginMethod
    public void prefetch(PluginCall call) {
        final String text = call.getString("text");
        final String lang = call.getString("lang", "fr");
        final String engine = call.getString("engine", "glados");
        final int speaker = call.getInt("speaker", "fr".equals(lang) ? 30 : 6);
        final float speed = call.getFloat("speed", 1.0f);
        final boolean robot = call.getBoolean("robot", true);
        final int snap = gen;
        if (text == null || text.trim().isEmpty()) {
            call.resolve();
            return;
        }
        exec.execute(() -> {
            try {
                for (String part : chunks(text)) {
                    if (snap != gen) break;
                    fetchChunk(part, engine, lang, speaker, speed, robot, snap);
                }
                call.resolve();
            } catch (Throwable t) {
                call.reject(String.valueOf(t.getMessage()));
            }
        });
    }

    @PluginMethod
    public void stop(PluginCall call) {
        gen++;
        stopTrack();
        call.resolve();
    }

    private void stopTrack() {
        AudioTrack t = current;
        if (t != null) {
            try { t.pause(); t.flush(); } catch (Exception ignored) { }
        }
    }

    // ───────────── découpage et cache ─────────────
    private static final class Pcm {
        final int rate;
        final float[] s;
        Pcm(int rate, float[] s) { this.rate = rate; this.s = s; }
    }

    /** Coupe aux fins de phrase et aux virgules ; les morceaux trop courts sont collés au suivant. */
    static List<String> chunks(String text) {
        List<String> out = new ArrayList<>();
        StringBuilder carry = new StringBuilder();
        for (String raw : text.trim().split("(?<=[.!?…;:,])\\s+")) {
            String p = raw.trim();
            if (p.isEmpty()) continue;
            if (carry.length() > 0) carry.append(' ');
            carry.append(p);
            if (carry.length() >= 10) {
                out.add(carry.toString());
                carry.setLength(0);
            }
        }
        if (carry.length() > 0) {
            if (out.isEmpty()) out.add(carry.toString());
            else out.set(out.size() - 1, out.get(out.size() - 1) + " " + carry);
        }
        return out;
    }

    private File cacheDir() {
        File d = new File(getContext().getCacheDir(), "tts");
        if (!d.isDirectory()) d.mkdirs();
        return d;
    }

    private static String keyOf(String engine, String lang, int speaker, float speed, boolean robot, String part) {
        String raw = engine + "|" + lang + "|" + speaker + "|" + speed + "|" + robot + "|" + part.toLowerCase(java.util.Locale.ROOT);
        try {
            byte[] h = java.security.MessageDigest.getInstance("SHA-1").digest(raw.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            for (byte b : h) sb.append(String.format("%02x", b));
            return sb.toString();
        } catch (Exception e) {
            return Integer.toHexString(raw.hashCode());
        }
    }

    /** Un morceau : depuis le disque s'il existe, sinon synthèse (puis mise en cache). null si annulé. */
    private Pcm fetchChunk(String part, String engine, String lang, int speaker, float speed, boolean robot, int my) throws Exception {
        String key = keyOf(engine, lang, speaker, speed, robot, part);
        Pcm hit = cacheGet(key);
        if (hit != null) return hit;
        ensureEngine(engine, lang);
        if (my != gen) return null;
        final long t0 = System.nanoTime();
        GeneratedAudio audio = tts.generate(part, "kokoro".equals(engine) ? speaker : 0, speed);
        secPerChar = 0.5 * secPerChar + 0.5 * ((System.nanoTime() - t0) / 1e9 / Math.max(1, part.length()));
        float[] s = audio.getSamples();
        if (s == null || s.length == 0 || s.length > rate * 60) throw new IOException("Audio invalide");
        s = trimSilence(s);
        if (robot && "kokoro".equals(engine)) s = robotize(s, rate);
        s = normalize(s);
        fade(s, rate);
        cachePut(key, rate, s);
        return new Pcm(rate, s);
    }

    private boolean isCached(String part, String engine, String lang, int speaker, float speed, boolean robot) {
        return new File(cacheDir(), keyOf(engine, lang, speaker, speed, robot, part) + ".pcm").isFile();
    }

    private Pcm cacheGet(String key) {
        File f = new File(cacheDir(), key + ".pcm");
        if (!f.isFile()) return null;
        try (DataInputStream in = new DataInputStream(new BufferedInputStream(new FileInputStream(f)))) {
            int r = in.readInt();
            int n = (int) ((f.length() - 4) / 2);
            if (r < 8000 || r > 48000 || n <= 0 || n > r * 60) {
                f.delete();
                return null;
            }
            byte[] b = new byte[n * 2];
            in.readFully(b);
            ByteBuffer bb = ByteBuffer.wrap(b).order(ByteOrder.LITTLE_ENDIAN);
            float[] s = new float[n];
            for (int i = 0; i < n; i++) s[i] = bb.getShort() / 32768f;
            f.setLastModified(System.currentTimeMillis());
            return new Pcm(r, s);
        } catch (Exception e) {
            f.delete();
            return null;
        }
    }

    private void cachePut(String key, int r, float[] s) {
        try {
            File dir = cacheDir();
            File tmp = new File(dir, key + ".tmp");
            ByteBuffer bb = ByteBuffer.allocate(s.length * 2).order(ByteOrder.LITTLE_ENDIAN);
            for (float v : s) bb.putShort((short) Math.max(-32768, Math.min(32767, Math.round(v * 32767f))));
            try (DataOutputStream out = new DataOutputStream(new BufferedOutputStream(new FileOutputStream(tmp)))) {
                out.writeInt(r);
                out.write(bb.array());
            }
            Files.move(tmp.toPath(), new File(dir, key + ".pcm").toPath(), StandardCopyOption.REPLACE_EXISTING);
            prune(dir);
        } catch (Exception ignored) {
            // le cache est facultatif
        }
    }

    private static void prune(File dir) {
        File[] fs = dir.listFiles((d, n) -> n.endsWith(".pcm"));
        if (fs == null) return;
        long total = 0;
        for (File f : fs) total += f.length();
        if (fs.length <= CACHE_MAX_FILES && total <= CACHE_MAX_BYTES) return;
        java.util.Arrays.sort(fs, (x, y) -> Long.compare(x.lastModified(), y.lastModified()));
        int i = 0;
        while (i < fs.length && (fs.length - i > CACHE_MAX_FILES || total > CACHE_MAX_BYTES)) {
            total -= fs[i].length();
            fs[i].delete();
            i++;
        }
    }

    // ───────────── traitement du signal ─────────────
    /** Effet métallique léger : filtre en peigne (écho très court) + légère saturation. */
    private static float[] robotize(float[] x, int rate) {
        final int d = (int) (rate * 0.0042); // ≈ 4,2 ms → résonance métallique
        float[] y = new float[x.length + d * 3];
        for (int i = 0; i < y.length; i++) {
            float v = i < x.length ? x[i] : 0f;
            if (i >= d) v += 0.55f * y[i - d];
            y[i] = v;
        }
        for (int i = 0; i < y.length; i++) y[i] = (float) Math.tanh(y[i] * 0.9f);
        return y;
    }

    /** Volume homogène d'un morceau à l'autre : on vise un niveau efficace (RMS), borné par le pic. */
    private static float[] normalize(float[] s) {
        float peak = 0;
        double sum = 0;
        for (float v : s) {
            if (!Float.isFinite(v)) throw new IllegalStateException("Echantillon invalide");
            peak = Math.max(peak, Math.abs(v));
            sum += (double) v * v;
        }
        double rms = Math.sqrt(sum / Math.max(1, s.length));
        double gain = Math.min(0.95 / Math.max(0.001, peak), 0.13 / Math.max(0.0001, rms));
        gain = Math.max(0.2, Math.min(4.0, gain));
        for (int i = 0; i < s.length; i++) s[i] *= (float) gain;
        return s;
    }

    /** Fondu de 6 ms aux deux bouts : pas de claquement quand deux morceaux s'enchaînent. */
    private static void fade(float[] s, int rate) {
        int n = Math.min(s.length / 2, (int) (rate * 0.006));
        for (int i = 0; i < n; i++) {
            float g = (float) i / n;
            s[i] *= g;
            s[s.length - 1 - i] *= g;
        }
    }

    private float[] trimSilence(float[] s) {
        final float th = 0.012f;
        final int pad = (int) (rate * 0.03);
        int a = 0;
        while (a < s.length && Math.abs(s[a]) < th) a++;
        int b = s.length;
        while (b > a && Math.abs(s[b - 1]) < th) b--;
        a = Math.max(0, a - pad);
        b = Math.min(s.length, b + pad);
        return (a == 0 && b == s.length) ? s : java.util.Arrays.copyOfRange(s, a, b);
    }

    // ───────────── moteur ─────────────
    /** Copie un dossier d'assets (décrit par files.json) dans le stockage de l'appli, une seule fois. */
    private File ensureAssets(String dir) throws Exception {
        Context context = getContext();
        AssetManager assets = context.getAssets();
        File root = new File(context.getNoBackupFilesDir(), "kokoro".equals(dir) ? "kokoro-v1-fp32" : "voice-" + dir);
        String manifest;
        try (InputStream in = assets.open(dir + "/files.json"); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
            manifest = out.toString(StandardCharsets.UTF_8.name());
        }
        JSONArray files = new JSONArray(manifest);
        for (int i = 0; i < files.length(); i++) {
            JSONObject f = files.getJSONObject(i);
            String name = f.getString("name");
            File target = new File(root, name);
            if (!target.getCanonicalPath().startsWith(root.getCanonicalPath() + File.separator)) throw new IOException("Fichier de voix invalide");
            if (target.isFile() && target.length() == f.getLong("bytes")) continue;
            File parent = target.getParentFile();
            if (!parent.isDirectory() && !parent.mkdirs()) throw new IOException("Stockage de la voix indisponible");
            File part = new File(parent, target.getName() + ".part");
            try (InputStream in = assets.open(dir + "/" + name); FileOutputStream out = new FileOutputStream(part)) {
                byte[] buf = new byte[65536];
                int n;
                while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
            }
            if (part.length() != f.getLong("bytes")) throw new IOException("Fichier de voix incomplet");
            Files.move(part.toPath(), target.toPath(), StandardCopyOption.REPLACE_EXISTING);
        }
        return root;
    }

    private synchronized void ensureEngine(String engine, String lang) throws Exception {
        String key = engine + "|" + lang;
        if (tts != null && key.equals(ttsKey)) return;
        if (tts != null) {
            tts.release();
            tts = null;
        }
        OfflineTtsModelConfig model = new OfflineTtsModelConfig();
        if ("kokoro".equals(engine)) {
            File root = ensureAssets("kokoro");
            OfflineTtsKokoroModelConfig kokoro = new OfflineTtsKokoroModelConfig();
            kokoro.setModel(new File(root, "model.onnx").getPath());
            kokoro.setVoices(new File(root, "voices.bin").getPath());
            kokoro.setTokens(new File(root, "tokens.txt").getPath());
            kokoro.setDataDir(new File(root, "espeak-ng-data").getPath());
            kokoro.setLang("en".equals(lang) ? "en-us" : "fr");
            model.setKokoro(kokoro);
        } else {
            // Voix GLaDOS : modèle VITS (Piper) propre à chaque langue.
            File root = ensureAssets("en".equals(lang) ? "glados_en" : "glados_fr");
            File esp = ensureAssets("espeak");
            model.setVits(new OfflineTtsVitsModelConfig(
                new File(root, "model.onnx").getPath(), "",
                new File(root, "tokens.txt").getPath(),
                new File(esp, "espeak-ng-data").getPath(), "",
                0.667f, 0.8f, 1.0f));
        }
        model.setNumThreads(4);
        model.setDebug(false);
        model.setProvider("cpu");
        OfflineTtsConfig config = new OfflineTtsConfig();
        config.setModel(model);
        config.setMaxNumSentences(1);
        OfflineTts engineObj = new OfflineTts(null, config);
        rate = engineObj.sampleRate();
        tts = engineObj;
        ttsKey = key;
    }
}
