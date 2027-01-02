// Shopkoeen venter paa soegeord, der er ved at blive lavet.
import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ ipcMain: {}, dialog: {}, shell: {}, clipboard: {} }));
const { AppSession } = await import('../electron/lib/ipc.mjs');

// Kun det af appen, koeen bruger. Vaerk n har fil n.
function koe({ paaVej = [], mangler = [] }) {
  const s = Object.create(AppSession.prototype);
  Object.assign(s, {
    koe: [], koeNr: 0, koeKoerer: false, sendt: [], paaVej: new Set(paaVej), mangler: new Set(mangler),
    broadcast() {}, log() {},
    requireWorks: () => ({ get: (id) => ({ effective: { title: `V${id}` } }), imageFile: (id) => ({ id }) }),
    catalog: { filesNeedingKeywords: () => [...s.mangler].map((id) => ({ id })) },
  });
  s.kwRunner = { running: true, skalLave: (id) => s.paaVej.has(id) };
  s._koeSend = async (k) => { k.status = 'sendt'; s.sendt.push(k.imageId); };
  return s;
}
const status = (s, id) => s.koe.find((k) => k.imageId === id);

describe('shopkoeen og soegeordene', () => {
  it('sender de andre foerst og vaerket, naar ordene er lavet', async () => {
    const s = koe({ paaVej: [1], mangler: [1] });
    s.koeTilfoej([1, 2]);
    await vi.waitFor(() => expect(s.sendt).toEqual([2]));
    expect(status(s, 1)).toMatchObject({ status: 'venter', venterOrd: true });
    s.paaVej.clear(); s.mangler.clear();
    await vi.waitFor(() => expect(s.sendt).toEqual([2, 1]));
    clearTimeout(s.koeRydTimer);
  });

  it('sender ikke, hvis ordene ikke blev faerdige, men kan sendes igen', async () => {
    const s = koe({ paaVej: [1], mangler: [1] });
    s.koeTilfoej([1]);
    await vi.waitFor(() => expect(status(s, 1).venterOrd).toBe(true));
    s.paaVej.clear(); s.kwRunner.running = false;
    await vi.waitFor(() => expect(status(s, 1).status).toBe('fejl'));
    expect(s.sendt).toEqual([]);
    await vi.waitFor(() => expect(s.koeKoerer).toBe(false));
    s.koeTilfoej([1]);
    await vi.waitFor(() => expect(s.sendt).toEqual([1]));
    clearTimeout(s.koeRydTimer);
  });
});
