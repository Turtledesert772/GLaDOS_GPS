// Édition à partager : le simulateur de conduite n'est pas embarqué. Même interface, aucune action.
export class Simulator {
  constructor() { this.mult = 1; }
  start() {}
  stop() {}
  deviate() {}
  setRoute() {}
  get running() { return false; }
}
