import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { invoke, onEvent } from '../api';
import { useKoe, koeTilfoej } from '../koe';
import ShopKoe from './ShopKoe';
import { CanvasFil } from './CanvasKanter';
import { aabnCanvas } from '../canvasFane';
import SkulpturMaal from './SkulpturMaal';

const HEX = /^#[0-9a-f]{6}$/i;

const CATEGORIES = ['Graphic Design', 'Photography', 'Paintings', 'Sculptures'];

const TEXT_LABELS = {
  description: 'Description',
  short_text: 'Short text',
  alt_text: 'Alt text',
};

// Vaerk-panelet (docs/plan-shop.md). Teksterne rettes kun her; Woo er en
// kopi. Felterne gemmes naar man forlader dem, ikke for hver tast, saa
// en igangvaerende rettelse aldrig bliver skrevet over af en genindlaesning.
// De felter, der kan skrives i, som tekst.
const felterFra = (w) => ({
  title: w.title ?? '',
  year: w.year ?? '',
  technique: w.technique ?? '',
  sectionColour: w.sectionColour ?? '',
  catalogueNumber: w.catalogueNumber ?? '',
  dimensions: w.dimensions ?? '',
  price: w.price ?? '',
  weight: w.weight ?? '',
  notes: w.notes ?? '',
  description: w.description ?? '',
  shortText: w.shortText ?? '',
  altText: w.altText ?? '',
});

// Afrundet, men et tal under graensen maa ikke staa som graensen (4,49).
const forhold = (k, min) => {
  const r = Math.round(k * 10) / 10;
  return `${(r >= min ? Math.floor(k * 10) / 10 : r).toFixed(1).replace('.', ',')}:1`;
};

export default function WorkPanel({ row, versions, tekstRev = 0, hasKey, shop, onShop, onError, children = null, shopNode = null, valgteVaerker = [] }) {
  const imageId = row.image_id;
  const [work, setWork] = useState(null);
  const [draft, setDraft] = useState({});
  const [busy, setBusy] = useState(false);
  // Farvevaelgeren melder hver bevaegelse; der gemmes, naar den staar stille.
  const [farveKontrast, setFarveKontrast] = useState(null);
  const farveTimer = useRef(null);
  // Den gemning der er i gang (true, naar den lykkes), ellers null.
  const gemmer = useRef(null);
  const [warnings, setWarnings] = useState([]);
  // Printformater, hvis canvas-kanter ikke er godkendt. Blokerer intet.
  const [kantMangler, setKantMangler] = useState([]);
  // Kanterne aendres andre steder (godkendt i Print, kategorien skiftet).
  useEffect(() => {
    let live = true;
    const af = onEvent((evt) => {
      if (evt.type !== 'kanter') return;
      invoke('kanter:mangler', { imageId: row.image_id })
        .then((l) => { if (live) setKantMangler(Array.isArray(l) ? l : []); })
        .catch(() => {});
    });
    return () => { live = false; af?.(); };
  }, [row.image_id]);
  // Vaerket i koeen til shoppen: venter, sendes, sendt, sprunget over
  // eller fejl. Det seneste, hvis det har vaeret der flere gange.
  const koe = useKoe();
  const iKoe = [...koe.vaerker].reverse().find((k) => k.imageId === imageId) ?? null;
  const sendes = iKoe?.status === 'venter' || iKoe?.status === 'sender';
  // Dialogen der spoerger, om en ny titel skal omdoebe filerne.
  const [omdoeb, setOmdoeb] = useState(null);
  // Naar koeen har sendt vaerket, hentes det igen (produktnummer, status).
  useEffect(() => {
    if (iKoe?.status !== 'sendt') return;
    invoke('work:get', { imageId }).then(adopt).catch(() => {});
  }, [iKoe?.status, iKoe?.tid]); // eslint-disable-line react-hooks/exhaustive-deps

  // patch er det, der lige er gemt. Det Stef har skrevet i de andre felter,
  // mens der blev gemt, bliver staaende og gemmes, naar feltet forlades.
  const adopt = (w, patch = null) => {
    const foer = patch && work ? felterFra(work) : null;
    setWork(w);
    setDraft((d) => {
      const ny = felterFra(w);
      if (!foer) return ny;
      for (const key of Object.keys(ny)) {
        const kolonne = key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
        const gemt = kolonne in patch ? patch[kolonne] : foer[key];
        if (String(d[key]) !== String(foer[key]) && String(d[key]) !== String(gemt ?? '')) ny[key] = d[key];
      }
      return ny;
    });
  };

  // Fix all colours har rettet farven: kun farvefeltet skiftes ud.
  useEffect(() => {
    let live = true;
    const af = onEvent((evt) => {
      if (evt.type !== 'farver' || !evt.rettede?.includes(imageId)) return;
      invoke('work:get', { imageId })
        .then((w) => {
          if (!live) return;
          setWork(w);
          setDraft((d) => ({ ...d, sectionColour: w.sectionColour ?? '' }));
        })
        .catch(() => {});
    });
    return () => { live = false; af?.(); };
  }, [imageId]);

  // Genindlaeses kun naar billedet skifter, eller naar det bliver godkendt
  // eller faerdigt: ellers ville katalogets haendelser, fx noegleord der
  // skrives loebende, nulstille det Stef er i gang med at skrive.
  useEffect(() => {
    let live = true;
    setWarnings([]);
    invoke('work:get', { imageId })
      .then((w) => {
        if (!live) return;
        adopt(w);
        // Et faerdigt vaerk uden tekster faar dem nu, sammen med skabelon,
        // sektionsfarve og noegleord, som et nyt vaerk ville have faaet.
        if (hasKey && w.eligible && !w.description && !w.altText) {
          invoke('work:auto', { imageId }).catch(() => {});
        }
      })
      .catch(onError);
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageId, row.rating, row.finished, tekstRev]);

  // Naar raekken i gitteret hentes igen (efter enhver aendring i kataloget,
  // fx et soegeord i Inspector), hentes vaerket ogsaa, saa shopstatus og
  // Update shop passer. Kun work: det man er i gang med at skrive, bliver.
  useEffect(() => {
    let live = true;
    invoke('work:get', { imageId })
      .then((w) => { if (live) setWork((cur) => (cur ? w : cur)); })
      .catch(() => {});
    invoke('kanter:mangler', { imageId })
      .then((l) => { if (live) setKantMangler(Array.isArray(l) ? l : []); })
      .catch(() => {});
    return () => { live = false; };
  }, [row]); // eslint-disable-line react-hooks/exhaustive-deps

  // Skulpturens kontrast mod sektionsfarven, den gemte.
  const farve = work?.sectionColour;
  const erSkulptur = work?.category === 'Sculptures';
  useEffect(() => {
    setFarveKontrast(null);
    if (!farve || !erSkulptur) return undefined;
    let live = true;
    invoke('work:kontrast', { imageId }).then((k) => { if (live) setFarveKontrast(k); }).catch(() => {});
    return () => { live = false; };
  }, [imageId, farve, erSkulptur]);

  if (!work) return null;

  // patch bruger databasens feltnavne. Ved en fejl rulles feltet tilbage
  // til det gemte, saa det der staar paa skaermen er det der er gemt.
  const commit = (patch) => {
    const gemning = (async () => {
      try {
        adopt(await invoke('work:save', { imageId, patch }), patch);
        return true;
      } catch (err) {
        onError(err);
        adopt(work);
        return false;
      }
    })();
    gemmer.current = gemning;
    gemning.then(() => { if (gemmer.current === gemning) gemmer.current = null; });
    return gemning;
  };

  const set = (key) => (e) => setDraft((d) => ({ ...d, [key]: e.target.value }));

  // Gemmer kun hvis feltet faktisk er aendret, saa et klik ind og ud ikke
  // skriver noget.
  const blurSave = (draftKey, column, saved) => () => {
    if (String(draft[draftKey] ?? '') !== String(saved ?? '')) commit({ [column]: draft[draftKey] });
  };

  // Titel og filnavn er det samme: en titel omdoeber vaerkmappen og filerne.
  // Foerst en plan; har den noget at omdoebe, viser en dialog hvad, ellers
  // gemmes titlen bare. Ogsaa en uaendret titel retter filer der hedder
  // noget andet.
  const gemTitel = async () => {
    const ny = String(draft.title ?? '').trim();
    if (!ny && !String(work.title ?? '')) return;
    if (!ny) {
      commit({ title: draft.title });
      return;
    }
    try {
      const plan = await invoke('work:omdoebPlan', { imageId, title: ny });
      if (plan && (plan.filer.length || (plan.mappe && plan.til !== plan.fra))) setOmdoeb({ ...plan, titel: ny });
      else if (ny !== String(work.title ?? '')) commit({ title: ny });
    } catch (err) {
      onError(err);
    }
  };
  const udfoerOmdoeb = async () => {
    const { titel } = omdoeb;
    setOmdoeb(null);
    try {
      adopt(await invoke('work:omdoeb', { imageId, title: titel }));
    } catch (err) {
      onError(err);
      adopt(work);
    }
  };
  const fortryd = () => {
    setOmdoeb(null);
    adopt(work);
  };

  const writeTexts = async (overwrite = false) => {
    setBusy(true);
    // Klikket paa knappen gemmer foerst noterne. Claude skal have de nye, og
    // kan de ikke gemmes, skrives der ikke ud fra de gamle.
    if (gemmer.current && !(await gemmer.current)) {
      setBusy(false);
      return;
    }
    try {
      const res = await invoke('work:writeTexts', { imageId, overwrite });
      if (res.needsConfirm) {
        const navne = res.edited.map((f) => TEXT_LABELS[f].toLowerCase()).join(', ');
        setBusy(false);
        if (window.confirm(`You have edited the ${navne}. Replace what you wrote with new drafts from Claude?`)) {
          await writeTexts(true);
        }
        return;
      }
      adopt(res.work);
      setWarnings(res.warnings);
    } catch (err) {
      onError(err);
    }
    setBusy(false);
  };

  const pickVideo = async () => {
    try {
      const path = await invoke('work:pickVideo');
      if (path) commit({ video: path });
    } catch (err) {
      onError(err);
    }
  };


  // Shop-knapperne gaar gennem hovedprocessen, som ejer noeglerne.
  const shopKald = async (kanal, besked) => {
    setBusy(true);
    try {
      const res = await invoke(kanal, { imageId });
      adopt(await invoke('work:get', { imageId }));
      onShop(besked(res));
    } catch (err) {
      onError(err);
    }
    setBusy(false);
  };

  // Vaerkerne laegges i koeen til shoppen og sendes ét ad gangen. Har
  // shoppen allerede et produkt med samme navn, springes vaerket over, og
  // koeen spoerger, om det produkt skal opdateres. Saa bliver der ikke lavet
  // en dublet.
  const flere = valgteVaerker.length > 1 && valgteVaerker.includes(imageId);
  const sendToShop = async (kobl = null) => {
    try {
      await koeTilfoej(flere && kobl == null ? valgteVaerker : [imageId], kobl);
    } catch (err) {
      onError(err);
    }
  };
  const publish = () => shopKald('shop:publish', (r) => `Product ${r.productId} is now ${r.status}`);
  // Af sitet igen: produktet bliver en kladde, ikke slettet, for gamle
  // ordrer peger paa det.
  const remove = () => {
    if (!window.confirm('Take the work off stefg.art? The product becomes a draft again (it is not deleted, so old orders still point to it), and the work goes back to Product.')) return;
    shopKald('shop:remove', (r) => `Product ${r.productId} is now a draft and off the site`);
  };
  // Seriens felter til shoppen. En ny serie faar altid en skabelon i
  // shoppen; en der findes, faar kun de felter der er udfyldt her.
  const saveSeries = async (patch) => {
    try {
      await invoke('ser:setShop', { seriesId: work.series.id, patch });
      adopt(await invoke('work:get', { imageId }));
    } catch (err) {
      onError(err);
      adopt(work);
    }
  };

  // Write intro: en ny intro fra Claude med det samme. Har Stef rettet i
  // introen, spoerges der foerst. Den sendes med naeste Update shop.
  const writeIntro = async (overwrite = false) => {
    setBusy(true);
    try {
      const res = await invoke('ser:writeIntro', { seriesId: work.series.id, overwrite });
      if (res.needsConfirm) {
        setBusy(false);
        if (window.confirm('You have edited the series intro. Replace it with a new one from Claude?')) await writeIntro(true);
        return;
      }
      adopt(await invoke('work:get', { imageId }));
      onShop('New series intro written. It goes to the shop with the next Update shop');
    } catch (err) {
      onError(err);
    }
    setBusy(false);
  };

  const skulptur = work.category === 'Sculptures';
  const kanSkrive = work.eligible && hasKey;
  const skriveHint = !work.eligible
    ? 'Texts unlock when the image is Approved and Finished'
    : !hasKey ? 'Add your Claude API key under Help first' : '';

  // To kolonner: vaerkets felter, serie og soegeord til venstre, teksterne
  // til hoejre, saa det hele kan ses uden at scrolle.
  const form = (
    <div className="vaerk vaerk-kolonner">
      <div className="vaerk-kolonne">
      <h4>Work</h4>
      <p className="vaerk-note">
        Texts are edited here only. The shop is a copy: anything changed in
        WooCommerce is overwritten the next time the work is sent.
      </p>

      <label>Title
        <input
          value={draft.title}
          placeholder={work.effective.title}
          onChange={set('title')}
          onBlur={gemTitel}
        />
      </label>
      <div className="vaerk-raekke">
        <label>Year
          <input
            value={draft.year}
            inputMode="numeric"
            placeholder={work.effective.year ? String(work.effective.year) : 'from the photo'}
            onChange={set('year')}
            onBlur={blurSave('year', 'year', work.year)}
          />
        </label>
        <label>Catalogue no.
          <input
            value={draft.catalogueNumber}
            placeholder={work.effective.catalogueNumber || 'none'}
            onChange={set('catalogueNumber')}
            onBlur={blurSave('catalogueNumber', 'catalogue_number', work.catalogueNumber)}
          />
        </label>
      </div>
      <label>Category
        <select value={work.category || ''} onChange={(e) => commit({ category: e.target.value })}>
          <option value="">Not set</option>
          {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        {/* Ikke et valg: alle vaerker saelges som print, undtagen malerier og
            skulpturer. Appen skriver det til shoppen (work_prints), saa
            produktsiden ved, om den skal vise printmulighederne. */}
        <span
          className="vaerk-tael"
          title="Set by the app from the category, and sent to the shop so the product page knows whether to show the print options."
        >
          {work.prints ? 'Offered as prints' : 'Sold as the original, not as prints'}
        </span>
        {work.kategoriFra && (
          <span className="vaerk-tael" title={work.kategoriFra}>Photography, set from the camera data ({work.kategoriFra})</span>
        )}
      </label>
      <label>Technique
        <input
          value={draft.technique}
          placeholder={skulptur ? 'Materials, such as wood and string' : 'Digital art'}
          onChange={set('technique')}
          onBlur={blurSave('technique', 'technique', work.technique)}
        />
      </label>
      <div className="vaerk-raekke">
        <label>Template
          <select value={work.template} onChange={(e) => commit({ template: e.target.value })}>
            <option value="spread">Spread</option>
            <option value="poster">Poster</option>
          </select>
        </label>
        <label>Section colour
          <span className="farve-felt">
            {/* Farven selv; et klik aabner farvevaelgeren. Uden en gyldig
                kode staar feltet tomt (stribet). */}
            <input
              type="color"
              className={`farve-proeve ${HEX.test(draft.sectionColour) ? '' : 'tom'}`}
              value={HEX.test(draft.sectionColour) ? draft.sectionColour.toLowerCase() : '#000000'}
              title="Choose the colour"
              onChange={(e) => {
                const v = e.target.value;
                setDraft((d) => ({ ...d, sectionColour: v }));
                clearTimeout(farveTimer.current);
                farveTimer.current = setTimeout(() => commit({ section_colour: v }), 500);
              }}
            />
            <input
              value={draft.sectionColour}
              placeholder="Series colour"
              onChange={set('sectionColour')}
              onBlur={blurSave('sectionColour', 'section_colour', work.sectionColour)}
            />
          </span>
        </label>
      </div>
      {farveKontrast && !farveKontrast.ok && (
        <div className="kant-advarsel farve-kontrast">
          <span>
            ⚠︎ Low contrast with {[
              !farveKontrast.skulpturOk && `the sculpture: ${forhold(farveKontrast.skulptur, 3)} (at least 3:1)`,
              !farveKontrast.tekstOk && `the text: ${forhold(farveKontrast.tekst, 4.5)} (at least 4,5:1)`,
            ].filter(Boolean).join(' and ')}
          </span>
          <button className="lille" title={`Same hue, ${farveKontrast.forslag}`} onClick={() => commit({ section_colour: farveKontrast.forslag })}>
            <span className="farve-plet" style={{ background: farveKontrast.forslag }} />
            Fix colour
          </button>
        </div>
      )}
      <label>Video
        <span className="vaerk-video">
          <span className="vaerk-sti" title={work.video || ''}>
            {work.video ? work.video.split('/').pop() : 'None'}
          </span>
          <button className="lille" onClick={pickVideo}>Choose …</button>
          {work.video && <button className="lille" onClick={() => commit({ video: '' })}>Remove</button>}
        </span>
      </label>


      {skulptur && (
        <SkulpturMaal key={imageId} value={work.dimensions ?? ''} onSave={(dimensions) => commit({ dimensions })} />
      )}
      {work.unique && (
        <div className="vaerk-raekke">
          {!skulptur && <label>Dimensions
            <input
              value={draft.dimensions}
              placeholder="60 × 80 cm"
              onChange={set('dimensions')}
              onBlur={blurSave('dimensions', 'dimensions', work.dimensions)}
            />
          </label>}
          <label>Weight (g)
            <input
              value={draft.weight}
              inputMode="numeric"
              placeholder="240"
              onChange={set('weight')}
              onBlur={blurSave('weight', 'weight_g', work.weight)}
            />
          </label>
          <label>Price
            <input
              value={draft.price}
              inputMode="decimal"
              placeholder="1200"
              onChange={set('price')}
              onBlur={blurSave('price', 'price', work.price)}
            />
          {skulptur && !work.price && <span className="vaerk-tael pris-mangler">No price: not for sale</span>}
          </label>
        </div>
      )}

      {/* Serie og soegeord, fra inspektoeren, saa hver ting kun staar ét sted. */}
      {children}
      </div>

      <div className="vaerk-kolonne">
      <h4>Texts</h4>
      <label>Your notes (sent to Claude)
        <textarea
          rows={3}
          value={draft.notes}
          placeholder="What, why, how"
          onChange={set('notes')}
          onBlur={blurSave('notes', 'notes', work.notes)}
        />
      </label>
      <div className="knapraekke">
        <button disabled={!kanSkrive || busy} onClick={() => writeTexts(false)} title={skriveHint}>
          {busy ? 'Writing …' : 'Write texts'}
        </button>
        {skriveHint && <span className="vaerk-note">{skriveHint}</span>}
      </div>
      {/* Under knappen: linjen forsvinder, naar noterne gemmes, og det sker midt
          i klikket. Stod den over, hoppede knappen vaek under musen. */}
      {skulptur && !work.notes && (
        <p className="vaerk-note">Write your notes first. Claude writes the texts and keywords of a sculpture from them, when you press Write texts.</p>
      )}
      {/* Serien skal staa i teksterne. Uden Stefs rettelser skriver appen dem
          selv om; ellers siges det her. */}
      {work.serieIkkeITekst && work.editedTexts.length > 0 && (
        <p className="vaerk-note">The description does not mention the series «{work.seriesName}». Write texts again to add it, or add it yourself.</p>
      )}
      {work.serieUdenSerie && (
        <p className="vaerk-note">The description mentions a series, but the work is in none. Write texts again, or change it yourself.</p>
      )}
      {warnings.length > 0 && (
        <ul className="vaerk-advarsler">
          {warnings.map((w) => <li key={w}>{w}</li>)}
        </ul>
      )}
      {[['description', 'description', 'Description', 7],
        ['alt_text', 'altText', 'Alt text', 2]].map(([column, key, label, rows]) => (
          <label key={column}>
            {label}
            {work.editedTexts.includes(column) && <span className="vaerk-rettet"> · edited by you</span>}
            <textarea
              rows={rows}
              className={column === 'description' ? 'vaerk-beskrivelse' : 'vaerk-alttekst'}
              value={draft[key]}
              onChange={set(key)}
              onBlur={blurSave(key, column, work[key])}
            />
            {column === 'description' && (
              <span className="vaerk-tael">{(draft[key].match(/\S+/g) || []).length} words</span>
            )}
            {column === 'alt_text' && <span className="vaerk-tael">{draft[key].length} characters</span>}
          </label>
        ))}
      </div>
    </div>
  );
  // Shoppen til sidst: den bruges foerst, naar alt andet er klar. I Product
  // staar den i hoejre kolonne med en tjekliste over det, der mangler.
  const mangler = [
    ['Category', Boolean(work.category)],
    ['Year', Boolean(work.effective.year)],
    ['Description', Boolean(work.description)],
    ['Alt text', Boolean(work.altText)],
    ...(work.unique ? [[skulptur && !work.price ? 'Price missing: not for sale' : 'Price', Boolean(work.price)]] : []),
    ...(skulptur
      ? [['Video', Boolean(work.video)], ['Dimensions', Boolean(work.dimensions)], ['Weight', Boolean(work.weight)]]
      : [[`Crops (${work.crops?.length || 0})`, (work.crops?.length || 0) > 0]]),
  ];
  const shopDel = (
    <div className="vaerk shop-del">
      <h4>Ready for the shop</h4>
      <ul className="tjekliste">
        {mangler.map(([navn, ok]) => <li key={navn} className={ok ? 'ok' : 'mangler'}>{navn}</li>)}
      </ul>
      <h4>Shop</h4>
      {kantMangler.length > 0 && (
        <p className="kant-advarsel" title="Sending is not blocked. Approve the canvas edges in Canvas.">
          ⚠︎ Canvas edges missing for {kantMangler.join(', ')}{' '}
          <button className="link" onClick={() => aabnCanvas({ imageId: row.image_id, format: kantMangler[0] })}>Open in Canvas</button>
        </p>
      )}
      {work.wooProductId && (
        <p className={work.shopAendret ? 'shop-status aendret' : 'shop-status'}>
          {work.shopAendret
            ? '● Changed in the app since it was last sent. Update shop to send it.'
            : '✓ The shop has what is here.'}
        </p>
      )}
      <p className="vaerk-note">
        {!work.wooProductId
          ? 'Not in the shop yet. Sending publishes it in the shop, and the work moves to Shop.'
          : work.wooStatus === 'publish'
            ? `Product ${work.wooProductId} is published in the shop. Sending again overwrites the texts there.`
            : `Product ${work.wooProductId} is a draft in the shop. Update shop sends the texts and publishes it; Publish only publishes it. Either moves the work to Shop.`}
      </p>
      {skulptur && !work.price && (
        <p className="kant-advarsel pris-mangler">
          ⚠︎ No price. It can be sent, and the site shows it as Not for sale. Write a price if it is for sale.
        </p>
      )}
      <div className="knapraekke shop-knapper">
        <button
          className={!work.wooProductId || work.shopAendret ? 'primaer' : ''}
          disabled={busy || (!flere && sendes) || (!flere && !work.eligible) || !shop?.harWoo || !shop?.harWp || shop?.formatOk === false
            || (!flere && work.wooProductId && work.shopAendret === false)}
          onClick={() => sendToShop()}
          title={flere ? 'The selected works go into the shop queue and are sent one at a time' : !work.eligible ? 'The image must be Approved and Finished'
            : work.wooProductId && work.shopAendret === false ? 'Nothing has changed since the work was last sent'
            : (!shop?.harWoo || !shop?.harWp) ? 'Add the WooCommerce key and the WordPress application password under Help'
              : shop?.formatOk === false ? 'The shop\'s product format has changed since the app was made for it. Sending is locked so no product is damaged.' : ''}
        >
          {flere ? `Send ${valgteVaerker.length} to shop` : work.wooProductId ? 'Update shop' : 'Send to shop'}
        </button>
        {work.wooProductId && work.wooStatus !== 'publish' && (
          <button disabled={busy || sendes} onClick={publish} title="Publish the draft in the shop. The work moves to Shop.">Publish</button>
        )}
        {work.wooProductId && work.wooStatus === 'publish' && (
          <button disabled={busy || sendes} onClick={remove} title="Take the product off the site. It becomes a draft again.">Remove from shop</button>
        )}
        <button
          onClick={() => invoke('img:openWorkFolder', { versionId: row.version_id }).catch(onError)}
          title="Open the work's folder with Original, Edits, Master and Print files"
        >
          Show in Finder
        </button>
      </div>
      <ShopKoe />
      {shop?.formatOk === false && (
        <ul className="vaerk-advarsler">
          {shop.formatProblems.slice(0, 4).map((p) => <li key={p}>{p}</li>)}
        </ul>
      )}
      {work.series && (
        <>
          <p className="vaerk-note">Series «{work.series.name}» in the shop. Empty fields are left as they are there.</p>
          <label>Series intro
            <textarea
              className="serie-intro"
              rows={4}
              defaultValue={work.series.intro ?? ''}
              key={`intro-${work.series.id}-${work.series.intro ?? ''}`}
              onBlur={(e) => { if (e.target.value !== (work.series.intro ?? '')) saveSeries({ intro: e.target.value }); }}
            />
          </label>
          <div className="knapraekke">
            <button
              disabled={!hasKey || busy}
              onClick={() => writeIntro(false)}
              title={hasKey ? 'Claude writes a new short intro for the series from the texts of its works' : 'Add your Claude API key under Help first'}
            >
              Write intro
            </button>
          </div>
          <div className="vaerk-raekke">
            <label>Series template
              <select value={work.series.template || ''} onChange={(e) => saveSeries({ template: e.target.value })}>
                <option value="">Not set</option>
                <option value="walkthrough">Walkthrough</option>
                <option value="wall">Wall</option>
              </select>
            </label>
            <label>Series colour
              <SerieFarve
                key={`colour-${work.series.id}-${work.series.colour}`}
                colour={work.series.colour ?? ''}
                onSave={(colour) => saveSeries({ colour })}
              />
            </label>
          </div>
        </>
      )}
      {/* Sidst: den bruges foerst, naar en ordre kommer. */}
      <CanvasFil imageId={row.image_id} onError={onError} />
    </div>
  );
  return (
    <>
      {form}
      {shopNode ? createPortal(shopDel, shopNode) : shopDel}
      {omdoeb && createPortal(
        <OmdoebDialog plan={omdoeb} onRename={udfoerOmdoeb} onCancel={fortryd} />,
        document.body
      )}
    </>
  );
}

// Dialogen naar titlen aendres: hvad der omdoebes, og et valg.
// Seriens farve som Section colour: en farveproeve man kan se og klikke paa,
// ved siden af koden. Stribet naar serien ingen farve har.
function SerieFarve({ colour, onSave }) {
  const [v, setV] = useState(colour);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <span className="farve-felt">
      <input
        type="color"
        className={`farve-proeve ${HEX.test(v) ? '' : 'tom'}`}
        value={HEX.test(v) ? v.toLowerCase() : '#000000'}
        title="Choose the colour"
        onChange={(e) => {
          const ny = e.target.value;
          setV(ny);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => onSave(ny), 500);
        }}
      />
      <input
        value={v}
        placeholder="#dd9933"
        onChange={(e) => setV(e.target.value)}
        onBlur={() => { if (v !== colour) onSave(v); }}
      />
    </span>
  );
}

function OmdoebDialog({ plan, onRename, onCancel }) {
  const nyMappe = Boolean(plan.mappe) && plan.til !== plan.fra;
  const kan = !plan.problemer.length;
  // Enter og Retur trykker den blaa knap (Rename files), Escape fortryder.
  useEffect(() => {
    const taste = (e) => {
      e.stopImmediatePropagation();
      if (e.key === 'Escape') onCancel();
      if (e.key === 'Enter') { e.preventDefault(); if (kan) onRename(); }
    };
    window.addEventListener('keydown', taste, true);
    return () => window.removeEventListener('keydown', taste, true);
  }, [onCancel, onRename, kan]);
  return (
    <div className="dialog-bag" onClick={onCancel}>
      <div className="dialog omdoeb-dialog" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <h3>Rename the files to «{plan.til}»?</h3>
        <p>{plan.dir
          ? `${plan.filer.length} file${plan.filer.length === 1 ? '' : 's'} in ${plan.dir}:`
          : `${nyMappe ? 'The work folder and ' : ''}${plan.filer.length} file${plan.filer.length === 1 ? '' : 's'}${nyMappe ? '' : ' that do not have the title yet'}:`}</p>
        <ul className="dialog-filer">
          {nyMappe && <li><span className="tom">Folder</span> {plan.mappe.fra} → {plan.mappe.til}</li>}
          {plan.filer.map((f) => (
            <li key={f.fra} title={`${f.fra} → ${f.til}`}>{f.fra} → {f.til.split('/').pop()}</li>
          ))}
        </ul>
        {plan.problemer.length > 0 && (
          <ul className="vaerk-advarsler">{plan.problemer.map((p) => <li key={p}>{p}</li>)}</ul>
        )}
        <p className="tom">
          The series, texts, crops and the link to the shop stay as they are. The product in the shop gets the new title the next time you update the shop.
        </p>
        <div className="knapraekke dialog-knapper">
          <button onClick={onCancel}>Cancel</button>
          <button className="primaer" disabled={!kan} onClick={onRename}>Rename files</button>
        </div>
      </div>
    </div>
  );
}

// Edit: vaerkets navn. Samme regel som i Product: en ny titel spoerger, om
// vaerkmappen og filerne, der hedder som vaerket, skal omdoebes.
export function VaerkNavn({ imageId, onError, onChanged }) {
  const [work, setWork] = useState(null);
  const [titel, setTitel] = useState('');
  const [omdoeb, setOmdoeb] = useState(null);
  const hent = () => invoke('work:get', { imageId }).then((w) => { setWork(w); setTitel(w.title ?? ''); }).catch(() => setWork(null));
  useEffect(() => { hent(); }, [imageId]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!work) return null;
  const gem = async (patch) => {
    try {
      const w = await invoke('work:save', { imageId, patch });
      setWork(w);
      setTitel(w.title ?? '');
      onChanged?.();
    } catch (err) { onError(err); hent(); }
  };
  const blur = async () => {
    const ny = String(titel ?? '').trim();
    if (!ny && !String(work.title ?? '')) return;
    if (!ny) { gem({ title: titel }); return; }
    try {
      const plan = await invoke('work:omdoebPlan', { imageId, title: ny });
      if (plan && (plan.filer.length || (plan.mappe && plan.til !== plan.fra))) setOmdoeb({ ...plan, titel: ny });
      else if (ny !== String(work.title ?? '')) gem({ title: ny });
    } catch (err) { onError(err); }
  };
  return (
    <>
      <label className="vaerk-navn">Title
        <input
          value={titel}
          placeholder={work.effective.title}
          onChange={(e) => setTitel(e.target.value)}
          onBlur={blur}
          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
        />
      </label>
      {omdoeb && createPortal(
        <OmdoebDialog
          plan={omdoeb}
          onRename={async () => {
            const t = omdoeb.titel;
            setOmdoeb(null);
            try {
              const w = await invoke('work:omdoeb', { imageId, title: t });
              setWork(w);
              setTitel(w.title ?? '');
              onChanged?.();
            } catch (err) { onError(err); hent(); }
          }}
          onCancel={() => { setOmdoeb(null); setTitel(work.title ?? ''); }}
        />,
        document.body,
      )}
    </>
  );
}
