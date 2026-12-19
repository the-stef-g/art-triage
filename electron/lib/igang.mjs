// Det der er i gang med printfiler og canvas-mastre, saa Print kan vise en
// roterende ring paa linjen. Noeglen er beskaeringens rel_path (en printfil)
// eller "imageId|format" (en canvas-master). trin er 'venter' (filen fra
// Gigapixel skrives stadig) eller 'laver'.
export class Igang {
  constructor(paaSkift = () => {}) {
    this.map = new Map();
    this.paaSkift = paaSkift;
  }

  saet(noegle, trin) {
    if (!noegle) return;
    if (trin) {
      if (this.map.get(noegle) === trin) return;
      this.map.set(noegle, trin);
    } else {
      if (!this.map.has(noegle)) return;
      this.map.delete(noegle);
    }
    this.paaSkift(this.liste());
  }

  // Alle med trin 'venter' blandt noeglerne som filter godtager, og som ikke
  // er i behold, fjernes (en runde er slut).
  rydVenter(behold, filter = () => true) {
    for (const [n, t] of [...this.map]) {
      if (t === 'venter' && filter(n) && !behold.has(n)) this.saet(n, null);
    }
  }

  // Koerer fn med noeglen sat til 'laver', og fjerner den igen, ogsaa ved en fejl.
  async koer(noegle, fn) {
    this.saet(noegle, 'laver');
    try {
      return await fn();
    } finally {
      this.saet(noegle, null);
    }
  }

  liste() {
    return [...this.map].map(([noegle, trin]) => ({ noegle, trin }));
  }
}
