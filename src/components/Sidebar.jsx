import { useEffect, useState } from 'react';
import { invoke, onEvent } from '../api';
import { koeTilfoej } from '../koe';
import FarveDialog from './FarveDialog';

// Sidepanelet er navigation: en visning ad gangen. Uden det her skulle
// man klikke sig ud af fx kandidatlisten, foer man kunne gaa til en
// serie, og det foeltes som at sidde fast. Et klik hvor som helst i
// panelet fører nu direkte derhen.
const KUN_EN_VISNING = {
  folder: null,
  serieId: null,
  keyword: null,
  kunKandidater: false,
};

// Tallene ved en mappe, i trafiklysets farver: grøn godkendt, gul
// kandidat, rød kasseret, graa ubedømt. Nuller udelades, saa raekken ikke
// fyldes med tal der ikke siger noget. Undermapper er talt med, saa
// tallene svarer til det man faar at se, naar man klikker paa mappen.
const TAL = [
  ['godkendt', 'tal-godkendt', 'approved'],
  ['kandidat', 'tal-kandidat', 'candidates'],
  ['kasseret', 'tal-kasseret', 'discarded'],
  ['ubedomt', 'tal-ubedomt', 'unrated'],
];

function Mappetal({ counts }) {
  if (!counts) return null;
  const viste = TAL.filter(([key]) => counts[key] > 0);
  if (!viste.length) return null;
  // Farverne holder tallene fra hinanden, saa et mellemrum er nok. En
  // lodret streg imellem fyldte mere end den forklarede.
  return (
    <span className="mappetal">
      {viste.map(([key, klasse, navn]) => (
        <span key={key} className={klasse} title={`${counts[key]} ${navn}`}>{counts[key]}</span>
      ))}
    </span>
  );
}

function FolderNode({ node, depth, filter, setFilter, onMoveTo, rodNavn = 'All images', udenTal = false }) {
  const [open, setOpen] = useState(depth < 1);
  const [dragOver, setDragOver] = useState(false);
  const aktiv = (filter.folder || '') === node.rel || (depth === 0 && !filter.folder);

  const onDrop = (e) => {
    e.preventDefault();
    setDragOver(false);
    try {
      const data = JSON.parse(e.dataTransfer.getData('application/x-art-triage-files'));
      if (onMoveTo && Array.isArray(data) && data.length) onMoveTo(data, node.rel);
    } catch {
      // ikke vores drag-data
    }
  };

  return (
    <div className="mappe-gren">
      <div
        className={`mappe ${aktiv ? 'aktiv' : ''} ${dragOver ? 'dragover' : ''}`}
        style={{ paddingLeft: `${depth * 14 + 8}px` }}
        onClick={() => setFilter((f) => ({ ...f, ...KUN_EN_VISNING, folder: node.rel || null }))}
        onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
      >
        {node.children.length > 0 && (
          <button
            className="pil"
            onClick={(e) => { e.stopPropagation(); setOpen(!open); }}
          >
            {open ? '▾' : '▸'}
          </button>
        )}
        <span className="mappenavn">{depth === 0 ? rodNavn : node.name}</span>
        {!(udenTal && depth === 0) && <Mappetal counts={node.counts} />}
      </div>
      {open && node.children.map((child) => (
        <FolderNode
          key={child.rel}
          node={child}
          depth={depth + 1}
          filter={filter}
          setFilter={setFilter}
          onMoveTo={onMoveTo}
        />
      ))}
    </div>
  );
}

// Kontrolpanelet for cloud-noegleordene. Det staar oven over ordene, saa
// det er tydeligt hvor de kommer fra, og hvad en koersel koster.
// Billeder der har mistet Claudes ord: hvor mange, hvad det cirka koster,
// og én knap, der laver dem igen.
function ManglerOrd({ status, act }) {
  if (!status?.mangler || status.koerer) return null;
  const n = status.mangler;
  return (
    <section className="mangler-ord">
      <h3>Missing keywords</h3>
      <p className="tom">
        {n} picture{n === 1 ? ' has' : 's have'} lost the keywords from Claude. Writing them again costs
        about ${status.manglerPris.toFixed(2)}. Your own words are not touched. Do this before you update the shop.
      </p>
      <button
        className="lille primaer"
        disabled={!status.harKey}
        title={status.harKey ? '' : 'Add your Claude API key under Help first'}
        onClick={act.kwLavManglende}
      >
        Write missing keywords ({n})
      </button>
    </section>
  );
}

// Skulpturer, hvor skulpturen eller teksten ikke staar tydeligt paa farven.
function FarveSektion() {
  const [farver, setFarver] = useState([]);
  const [aaben, setAaben] = useState(null);
  const [fejl, setFejl] = useState(null);
  useEffect(() => {
    let live = true;
    let ur = null;
    const hent = () => invoke('work:farverAtRette').then((f) => { if (live) setFarver(f); }).catch(() => {});
    hent();
    const af = onEvent((evt) => {
      if (evt.type !== 'changed' && evt.type !== 'farver') return;
      clearTimeout(ur);
      ur = setTimeout(hent, 300);
    });
    return () => { live = false; clearTimeout(ur); af?.(); };
  }, []);
  // Listen hentes igen, saa den viser farverne, som de er nu.
  const aabn = async () => {
    try {
      const nu = await invoke('work:farverAtRette', { medBillede: true });
      setFarver(nu);
      if (nu.length) setAaben(nu);
    } catch (err) { setFejl(String(err?.message || err)); }
  };
  const ret = async () => {
    const valg = aaben.map(({ imageId, foer, efter }) => ({ imageId, foer, efter }));
    setAaben(null);
    setFejl(null);
    try {
      await invoke('work:retFarver', { valg });
      setFarver(await invoke('work:farverAtRette'));
    } catch (err) { setFejl(String(err?.message || err)); }
  };
  if (!farver.length && !aaben && !fejl) return null;
  return (
    <section>
      <h3>Section colours</h3>
      <p className="tom">
        {farver.length} sculpture{farver.length === 1 ? '' : 's'} where the sculpture or the text is hard to see on the colour.
      </p>
      <button className="lille primaer" disabled={!farver.length} title="See the old and the new colours first" onClick={aabn}>
        Fix all colours ({farver.length})
      </button>
      {fejl && <p className="shop-fremdrift fejl" role="status">✕ {fejl}</p>}
      {aaben && <FarveDialog farver={aaben} onCancel={() => setAaben(null)} onOk={ret} />}
    </section>
  );
}

function Noegleordskoe({ status, act }) {
  if (!status) return null;
  const { harKey, koe, koerer, model, modeller, progress } = status;

  if (!harKey) {
    return (
      <p className="kw-koe tom">
        Keywords come from Claude. Add your API key under Help to switch it on.
      </p>
    );
  }

  return (
    <div className="kw-koe">
      <div className="kw-raekke">
        <select
          value={model}
          onChange={(e) => act.kwSetModel(e.target.value)}
          disabled={koerer}
          title="Haiku is the cheapest. Opus writes the most precise keywords and costs about five times as much."
        >
          {modeller.map((m) => <option key={m.id} value={m.id}>{m.navn}</option>)}
        </select>
        {koerer ? (
          <button className="lille" onClick={act.kwStop}>Stop</button>
        ) : (
          <button
            className="lille"
            onClick={act.kwRun}
            disabled={koe === 0}
            title="Send the masters that have not been analysed yet. Only files in a work's Masters folder get keywords; a new master is sent by itself."
          >
            {koe > 0 ? `Analyse ${koe}` : 'Nothing waiting'}
          </button>
        )}
      </div>
      {koerer && progress && (
        <p className="kw-fremdrift">
          {progress.done}/{progress.total} · ${progress.cost.toFixed(2)}
        </p>
      )}
      {!koerer && progress?.phase === 'stoppet' && (
        <p className="kw-fremdrift">Stopped after {progress.done} images · ${progress.cost.toFixed(2)}</p>
      )}
      {!koerer && progress?.phase === 'faerdig' && progress.done > 0 && (
        <p className="kw-fremdrift">Done: {progress.done} images · ${progress.cost.toFixed(2)}</p>
      )}
      {!koerer && koe === 0 && (
        <button className="lille kw-igen" onClick={act.kwReanalyse}>Analyse everything again</button>
      )}
    </div>
  );
}

const FASE_TEKST = {
  2: ['Edit', 'Approved works without a master, and candidates to edit before you decide. Send a copy to an editor, and make the master as the last step.'],
  3: ['Crop', 'The masters and their crops. Each crop is its own file in Masters.'],
  4: ['Print', 'The crops and their enlargements. Each enlargement becomes a print file for Prodigi: a PNG in sRGB at full size, in the work\'s Print files folder.'],
};

export default function Sidebar({
  tree, series, topKeywords, filter, setFilter, onMoveTo, onRemoveFromSelected,
  kwStatus, act, fase = 1, editVaerker = null, aendrede = 0, shop = null,
}) {
  // Update all changed: alle aendrede vaerker i shopkoeen paa én gang.
  // Koeen springer dem over, der allerede venter eller sendes.
  const [sendAlle, setSendAlle] = useState(null);
  const sendAendrede = async () => {
    setSendAlle({ busy: true });
    try {
      const ids = await invoke('shop:aendrede');
      const { lagt } = await koeTilfoej(ids);
      setSendAlle({ besked: lagt ? `${lagt} work${lagt === 1 ? '' : 's'} put in the shop queue` : 'They are already in the shop queue' });
    } catch (err) {
      setSendAlle({ fejl: String(err?.message || err) });
    }
  };
  const sendAlleHvorfor = !shop?.harWoo || !shop?.harWp
    ? 'Add the WooCommerce key and the WordPress application password under Help'
    : shop?.formatOk === false
      ? 'The shop\'s product format has changed since the app was made for it. Sending is locked so no product is damaged.'
      : kwStatus?.koerer ? 'Keywords are being written. Wait until they are done, so the works are only sent once.'
      : aendrede === 0 ? 'Nothing has changed since the works were last sent' : '';
  const visSerie = (id) => setFilter((f) => ({ ...f, ...KUN_EN_VISNING, serieId: id }));
  const visNoegleord = (word) => setFilter((f) => ({ ...f, ...KUN_EN_VISNING, keyword: word }));

  // Hver fase viser det den bruger: mapperne til sorteringen, serier og
  // noegleord til produktet. Fase 2, 4 og 5 arbejdes i inspektoeren.
  // Fase 2: vaerkernes mapper i Approved, kun dem der endnu ikke har en
  // master. Et klik viser kun det vaerks filer. Der flyttes ikke filer her:
  // mapperne i et vaerk er appens struktur.
  if (fase === 2) {
    const approved = tree?.children?.find((c) => c.rel === 'Approved');
    const navne = new Set(editVaerker || []);
    const rod = approved
      ? { ...approved, children: approved.children.filter((c) => navne.has(c.name)) }
      : null;
    return (
      <aside className="sidebar">
        <section>
          <h3>Folders</h3>
          {rod && rod.children.length > 0 ? (
            <FolderNode node={rod} depth={0} filter={filter} setFilter={setFilter} onMoveTo={null} rodNavn="All works" udenTal />
          ) : (
            <p className="tom">{FASE_TEKST[2][1]}</p>
          )}
        </section>
      </aside>
    );
  }

  if (fase !== 1 && fase !== 5 && fase !== 6) {
    return (
      <aside className="sidebar">
        <section>
          <h3>{FASE_TEKST[fase]?.[0]}</h3>
          <p className="tom">{FASE_TEKST[fase]?.[1]}</p>
        </section>
      </aside>
    );
  }

  return (
    <aside className="sidebar">
      {fase === 1 && (
      <section>
        <h3>Folders</h3>
        {tree && (
          <FolderNode node={tree} depth={0} filter={filter} setFilter={setFilter} onMoveTo={onMoveTo} />
        )}
      </section>
      )}
      {/* Kandidatlisten stod her som sin egen sektion. Den er taget ud
          igen: Candidates-chippen i vaerktoejslinjen goer det samme, og
          to veje til den samme visning er én for meget. */}
      {(fase === 5 || fase === 6) && (
      <>
      {/* Det der skal ordnes, foer der sendes: derfor oeverst. */}
      <ManglerOrd status={kwStatus} act={act} />
      <FarveSektion />
      {/* Vaerker i shoppen, der er aendret i appen siden de sidst blev sendt. */}
      {(aendrede > 0 || filter.kunAendrede) && (
        <section>
          <h3>Changed</h3>
          <p className="tom">
            {aendrede} work{aendrede === 1 ? '' : 's'} changed in the app since last sent to the shop.
          </p>
          <button
            className={`lille ${filter.kunAendrede ? 'aktiv' : ''}`}
            onClick={() => setFilter((f) => ({ ...f, kunAendrede: !f.kunAendrede }))}
          >
            {filter.kunAendrede ? 'Show all' : 'Show only changed'}
          </button>
          <button
            className="lille update-alle primaer"
            disabled={Boolean(sendAlleHvorfor) || sendAlle?.busy}
            title={sendAlleHvorfor || 'The changed works go into the shop queue and are sent one at a time'}
            onClick={sendAendrede}
          >
            Update all changed ({aendrede})
          </button>
          {kwStatus?.koerer && <p className="tom">Waiting for the keywords to be written.</p>}
          {sendAlle?.besked && <p className="shop-fremdrift ok" role="status">✓ {sendAlle.besked}</p>}
          {sendAlle?.fejl && <p className="shop-fremdrift fejl" role="status">✕ {sendAlle.fejl}</p>}
        </section>
      )}
      <PrisSektion />
      <TekstSektion aendret={Boolean(shop?.teksterAendret)} />
      <section>
        <h3>Series</h3>
        {series.length === 0 && <p className="tom">No series yet</p>}
        {series.map((s) => (
          <div
            key={s.id}
            className={`serie ${filter.serieId === s.id ? 'aktiv' : ''}`}
            onClick={() => visSerie(s.id)}
          >
            <span className="serienavn">{s.name}</span>
            <span className="antal">{s.image_count}</span>
          </div>
        ))}
      </section>
      {/* I Product rettes et vaerks soegeord i hoejre kolonne; her staar
          kun koeren, saa ordene ikke staar to steder. I Shop kan man
          stadig klikke paa et ord og se alle vaerkerne med det. */}
      <section>
        <h3>{fase === 5 ? 'Automatic keywords' : 'Keywords'}</h3>
        <Noegleordskoe status={kwStatus} act={act} />
        {fase === 6 && topKeywords.length === 0 && <p className="tom">No keywords yet</p>}
        {fase === 6 && (
        <div className="chips">
          {topKeywords.map((k) => (
            <span
              key={k.word}
              className={`chip kw-chip ${filter.keyword === k.word ? 'aktiv' : ''}`}
            >
              <button
                className="kw-vaelg"
                onClick={() => visNoegleord(k.word)}
              >
                {k.word} <span className="antal">{k.antal}</span>
              </button>
              <button
                className="chip-fjern"
                title="Remove the keyword from the selected images. Click the keyword first to see them, then select the ones it is wrong for."
                onClick={() => onRemoveFromSelected(k.word)}
              >
                ×
              </button>
            </span>
          ))}
        </div>
        )}
      </section>
      </>
      )}
    </aside>
  );
}

// Prislisten for print, og knappen der laegger den ud paa alle
// printprodukter i shoppen: varianter og priser, ikke tekster og billeder.
function PrisSektion() {
  const [liste, setListe] = useState(null);
  const [status, setStatus] = useState(null);
  const [prisRes, setPrisRes] = useState(null);
  const [tjekRes, setTjekRes] = useState(null);
  useEffect(() => { invoke('print:prisliste').then(setListe).catch(() => {}); }, []);
  useEffect(() => onEvent((evt) => {
    if (evt.type === 'shopFremdrift') setStatus((s) => (s?.igang ? { igang: true, tekst: evt.tekst } : s));
  }), []);
  const opdater = async () => {
    setStatus({ igang: true, tekst: 'Starting' });
    try {
      const res = await invoke('shop:updateAllPrints');
      setStatus({ igang: false, ok: true, tekst: `Updated ${res.antal} print product${res.antal === 1 ? '' : 's'} to price list ${res.version}` });
    } catch (err) {
      setStatus({ igang: false, ok: false, tekst: `Not updated: ${String(err?.message || err).replace(/^Error: /, '')}` });
    }
  };
  // Stoerrelser der er udgaaet af listen, bliver private (ikke slettet).
  const slaaFra = async () => {
    setStatus({ igang: true, tekst: 'Starting' });
    setPrisRes(null);
    setTjekRes(null);
    try {
      const res = await invoke('shop:turnOffRetired');
      const dele = Object.entries(res.prStoerrelse).map(([k, n]) => `${k}: ${n}`).join(', ');
      setStatus({
        igang: false,
        ok: true,
        tekst: res.varianter
          ? `Turned off ${res.varianter} variant${res.varianter === 1 ? '' : 's'} on ${res.produkter} product${res.produkter === 1 ? '' : 's'} (private, not deleted). ${dele}.${res.allerede ? ` ${res.allerede} were off already.` : ''}`
          : `No variants in retired sizes${res.allerede ? ` (${res.allerede} are off already)` : ''}.`,
      });
    } catch (err) {
      setStatus({ igang: false, ok: false, tekst: `Not done: ${String(err?.message || err).replace(/^Error: /, '')}` });
    }
  };
  // Kun priserne: regular_price paa varianterne, der ikke allerede har listens pris.
  const priser = async () => {
    setStatus({ igang: true, tekst: 'Starting' });
    setPrisRes(null);
    setTjekRes(null);
    try {
      const res = await invoke('shop:updatePrintPrices');
      const fl = (n, ord) => `${n} ${ord}${n === 1 ? '' : 's'}`;
      const alle = res.aendredeVarianter + res.rigtige;
      setStatus({
        igang: false,
        ok: true,
        tekst: `Price list ${res.version}: ${alle} variants checked on ${res.produkter} products. `
          + `${res.aendredeVarianter} changed (on ${fl(res.aendredeProdukter, 'product')}), ${res.rigtige} already right.`
          + (res.slaaetFra ? ` ${res.slaaetFra} turned off (private) left alone.` : ''),
      });
      setPrisRes(res);
    } catch (err) {
      setStatus({ igang: false, ok: false, tekst: `Not updated: ${String(err?.message || err).replace(/^Error: /, '')}` });
    }
  };
  // Check print variants laeser kun; Make all prints identical retter de
  // afvigende produkter, appen kender, og tjekker igen.
  const tjekTekst = (t) => (t.afvigende.length
    ? `${t.ens} of ${t.produkter} print products match price list ${t.version}. ${t.afvigende.length} differ${t.kanRettes < t.afvigende.length ? `, ${t.afvigende.length - t.kanRettes} of them not in the app` : ''}.`
    : `All ${t.produkter} print products match price list ${t.version}.`);
  const tjek = async () => {
    setStatus({ igang: true, tekst: 'Starting' });
    setPrisRes(null);
    setTjekRes(null);
    try {
      const res = await invoke('shop:checkPrintVariants');
      setStatus({ igang: false, ok: true, tekst: tjekTekst(res) });
      setTjekRes(res);
    } catch (err) {
      setStatus({ igang: false, ok: false, tekst: `Not checked: ${String(err?.message || err).replace(/^Error: /, '')}` });
    }
  };
  const goerEns = async () => {
    const ids = tjekRes.afvigende.filter((r) => r.kendt).map((r) => r.productId);
    setStatus({ igang: true, tekst: 'Starting' });
    try {
      const res = await invoke('shop:makePrintsIdentical', { productIds: ids });
      setStatus({ igang: false, ok: true, tekst: `Made ${res.rettet} product${res.rettet === 1 ? '' : 's'} identical. ${tjekTekst(res.tjek)}` });
      setTjekRes(res.tjek);
    } catch (err) {
      setStatus({ igang: false, ok: false, tekst: `Not done: ${String(err?.message || err).replace(/^Error: /, '')}` });
    }
  };
  // Tags med store bogstaver fra foer soegeordene blev smaa.
  const smaaTags = async () => {
    setStatus({ igang: true, tekst: 'Reading the tags' });
    try {
      const res = await invoke('shop:smaaTags');
      setStatus({
        igang: false,
        ok: true,
        tekst: (res.rettet ? `Made ${res.rettet} of ${res.alle} tag${res.alle === 1 ? '' : 's'} lowercase` : `All ${res.alle} tags were lowercase already`)
          + (res.sprunget.length ? `. Not renamed: ${res.sprunget.join(', ')}` : ''),
      });
    } catch (err) {
      setStatus({ igang: false, ok: false, tekst: `Not done: ${String(err?.message || err).replace(/^Error: /, '')}` });
    }
  };
  return (
    <section>
      <h3>Prices</h3>
      <p className="tom">
        Price list {liste?.version ?? '…'}{liste?.dato ? ` (${liste.dato})` : ''}. Turn off retired sizes sets variants in sizes the list no longer has to private. Update print prices in shop
        changes only the price of the variants that differ from the list, on every print product in the shop.
        Check print variants shows the products whose variants differ from the list. Update all prints puts the list's variants on the products the app knows. Texts and pictures are left alone.
      </p>
      <div className="knapraekke">
        <button
          disabled={status?.igang}
          onClick={slaaFra}
          title="Set print variants in sizes the price list no longer has (120 × 120 cm since 3.2) to private. They are not deleted, and nothing else is changed."
        >
          Turn off retired sizes
        </button>
        <button
          disabled={status?.igang}
          onClick={priser}
          title="Set the price of every print variant in the shop to the price list. Only the price is changed, and only where it differs."
        >
          Update print prices in shop
        </button>
        <button
          disabled={status?.igang}
          onClick={tjek}
          title="Compare every print product in the shop with the price list. Nothing is changed."
        >
          Check print variants
        </button>
        <button disabled={status?.igang} onClick={opdater}>Update all prints</button>
        <button
          disabled={status?.igang}
          onClick={smaaTags}
          title="Rename every product tag in the shop that has capitals to lowercase, as in the app. Products are not sent again."
        >
          Lowercase all tags
        </button>
      </div>
      {status && (
        <p className={`shop-fremdrift ${status.igang ? 'igang' : status.ok ? 'ok' : 'fejl'}`} role="status">
          {status.igang ? `${status.tekst} …` : `${status.ok ? '✓' : '✕'} ${status.tekst}`}
        </p>
      )}
      {tjekRes && !status?.igang && tjekRes.afvigende.length > 0 && (
        <div className="pris-rapport">
          {tjekRes.kanRettes > 0 && (
            <div className="knapraekke">
              <button
                onClick={goerEns}
                title="Give the products that differ, and that the app knows, exactly the variants of the price list. Texts, pictures and stock are left alone."
              >
                Make all prints identical
              </button>
            </div>
          )}
          {tjekRes.afvigende.map((r) => (
            <div key={r.productId}>
              <strong>{r.navn}</strong>{!r.kendt && ' (not in the app: send it from the app once)'}
              <ul>
                {r.mangler.length > 0 && <li title={r.mangler.join('\n')}>Missing {r.mangler.length}: {r.mangler.slice(0, 3).join('; ')}{r.mangler.length > 3 ? ' …' : ''}</li>}
                {r.overskud.length > 0 && <li title={r.overskud.join('\n')}>Extra {r.overskud.length}: {r.overskud.slice(0, 3).join('; ')}{r.overskud.length > 3 ? ' …' : ''}</li>}
                {r.forkert.length > 0 && <li title={r.forkert.join('\n')}>Wrong {r.forkert.length}: {r.forkert.slice(0, 2).join('; ')}{r.forkert.length > 2 ? ' …' : ''}</li>}
              </ul>
            </div>
          ))}
        </div>
      )}
      {prisRes && !status?.igang && (
        <div className="pris-rapport">
          {Object.entries(prisRes.prMateriale).map(([navn, n]) => (
            <p key={navn}>{navn}: {n.aendret} changed, {n.rigtige} already right ({n.aendret + n.rigtige})</p>
          ))}
          {prisRes.ukendte > 0 && <p>{prisRes.ukendte} variant{prisRes.ukendte === 1 ? '' : 's'} not in the price list, left alone</p>}
          {prisRes.eksempler.map((e) => (
            <div key={e.productId}>
              <strong>{e.produkt}</strong>
              <ul>
                {e.aendringer.slice(0, 4).map((x) => <li key={x.variant}>{x.variant}: {x.foer || '–'} → {x.efter} kr</li>)}
                {e.aendringer.length > 4 && <li>and {e.aendringer.length - 4} more</li>}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

// Shoppens faste tekster: betingelser, privatlivspolitik, teksten i kassen
// og i ordremailen. De staar i appen og sendes herfra.
function TekstSektion({ aendret }) {
  const [status, setStatus] = useState(null);
  useEffect(() => onEvent((evt) => {
    if (evt.type === 'shopFremdrift') setStatus((s) => (s?.igang ? { igang: true, tekst: evt.tekst } : s));
  }), []);
  const opdater = async () => {
    setStatus({ igang: true, tekst: 'Starting' });
    try {
      const res = await invoke('shop:updateTexts');
      const advarsel = res.advarsler?.length ? ` Not set: ${res.advarsler.join('; ')}` : '';
      setStatus({ igang: false, ok: !res.advarsler?.length, tekst: `Terms, privacy policy, checkout and order email updated (${res.dato}).${advarsel}` });
    } catch (err) {
      setStatus({ igang: false, ok: false, tekst: `Not updated: ${String(err?.message || err).replace(/^Error: /, '')}` });
    }
  };
  return (
    <section>
      <h3>Shop texts</h3>
      <p className="tom">
        The terms and conditions, the privacy policy, the text above the order button and the order email
        are kept in the app. Update shop texts puts them in the shop and publishes the two pages.
      </p>
      <div className="knapraekke">
        {/* Fasens farve, naar teksterne er aendret, siden de sidst blev sendt. */}
        <button
          className={aendret ? 'primaer' : ''}
          disabled={status?.igang}
          onClick={opdater}
          title={aendret ? 'The texts have changed in the app since they were last sent' : 'The shop has the texts that are in the app'}
        >
          Update shop texts
        </button>
      </div>
      {status && (
        <p className={`shop-fremdrift ${status.igang ? 'igang' : status.ok ? 'ok' : 'fejl'}`} role="status">
          {status.igang ? `${status.tekst} …` : `${status.ok ? '✓' : '✕'} ${status.tekst}`}
        </p>
      )}
    </section>
  );
}
