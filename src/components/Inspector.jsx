import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { invoke, thumbUrl } from '../api';
import { formatBytes, formatDate, fileName, foraeldetTekster, erEditFil } from '../util';
import WorkPanel, { VaerkNavn } from './WorkPanel';
import CropModal from './CropModal';
import { forstoerrelseStatus, gigapixelMaal } from '../printmaal';
import { KantKort } from './CanvasKanter';

// dataRev taeller op hver gang kataloget melder en aendring. Uden den
// blev noegleordene kun hentet naar man skiftede billede, saa ord Claude
// lige havde skrevet foerst dukkede op hvis man gik væk og tilbage igen.
export default function Inspector({
  row, fase = 1, selectedCount, valgteVaerker = [], activeKeyword, editors, statusNavne = [], series, act, dataRev, tekstRev = 0, hasKey, shop, onShop, onError,
  shopNode = null, cropNode = null, formatAntal = null, onVaelgFormat = null,
}) {
  const [versions, setVersions] = useState([]);
  const [keywords, setKeywords] = useState([]);
  const [nytOrd, setNytOrd] = useState('');
  // Beskaeringen der er ved at blive fjernet, med filerne i dens kaede.
  const [slet, setSlet] = useState(null);
  // Edit paa originalen med flere redigeringer: hvilken bliver originalen.
  const [nyOriginal, setNyOriginal] = useState(null);
  // Crop: formaterne der er slaaet fra for vaerket.
  const [formaterFra, setFormaterFra] = useState([]);
  useEffect(() => {
    if (fase !== 3 || !row?.image_id) return;
    invoke('work:formaterFra', { imageId: row.image_id }).then(setFormaterFra).catch(() => setFormaterFra([]));
  }, [fase, row?.image_id, dataRev]);
  // Bredden Gigapixel skal forstoerre den aktive beskaering til, i pixels.
  const [gigaBredde, setGigaBredde] = useState(null);

  const loadKeywords = () => {
    if (row) invoke('kw:forFile', { fileId: row.file_id }).then(setKeywords).catch(() => {});
  };

  useEffect(() => {
    if (!row) {
      setVersions([]);
      setKeywords([]);
      return;
    }
    invoke('img:imageVersions', { imageId: row.image_id }).then(setVersions).catch(() => {});
    loadKeywords();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [row?.version_id, row?.file_id, row?.image_id, row?.mtime, dataRev]);

  const tilfoejOrd = async (valgtOrd = null) => {
    const ord = String(valgtOrd ?? nytOrd).trim();
    if (!ord || !row) return;
    try {
      await invoke('kw:add', { fileId: row.file_id, word: ord });
      setNytOrd('');
      loadKeywords();
    } catch {
      // ignoreres; chippen dukker ikke op
    }
  };

  // Et faelles serieord ville komme igen ved naeste skanning, hvis det kun
  // blev fjernet her. Saa er valget: fjern det fra hele serien, eller lad
  // vaere.
  const fjernOrd = async (word) => {
    if (!row) return;
    try {
      const serie = await invoke('kw:serieOrd', { fileId: row.file_id, word });
      if (serie) {
        const ok = window.confirm(
          `«${word}» is shared by the series «${serie.serie}»: ${serie.fileIds.length} of its ${serie.antal} works have it. `
          + 'Removed from this work only, it would come back at the next scan.\n\n'
          + `OK removes «${word}» from all the works in the series. Cancel keeps it.`
        );
        if (!ok) return;
        await invoke('kw:removeFromFiles', { fileIds: serie.fileIds, word });
      } else {
        await invoke('kw:remove', { fileId: row.file_id, word });
      }
      loadKeywords();
    } catch {
      // ignoreres
    }
  };

  if (!row) {
    return (
      <aside className="inspector">
        <p className="tom">Select an image to see details</p>
        {/* Genvejene stod her, altsaa netop naar der ikke var noget at
            bruge dem paa. De er flyttet op i vaerktoejslinjen, hvor de
            baade er fremme hele tiden og kan klikkes. */}
      </aside>
    );
  }

  // Det der kan beskaeres er værkets master: den valgte fil hvis den ligger i
  // Master, ellers den foerste fil i Master. Uden en er vaerket ikke faerdigt.
  const iMaster = (rel) => /^Approved\/[^/]+\/Masters\//.test(rel);
  const iMappen = versions.filter((v) => v.present !== 0 && iMaster(v.rel_path));
  const masterVersion = iMaster(row.rel_path) && !row.crop
    ? row
    : iMappen.find((v) => !v.crop) || (iMaster(row.rel_path) ? row : iMappen[0]);
  const master = masterVersion ? {
    version_id: masterVersion.version_id ?? masterVersion.id,
    file_id: masterVersion.file_id ?? masterVersion.effective_file_id,
    mtime: masterVersion.mtime,
    rotation: masterVersion.rotation || 0,
    rel_path: masterVersion.rel_path,
  } : null;
  // Beskaeringerne af masteren. En beskaering lavet foer masteren sidst blev
  // aendret, er foraeldet (samme graense som kataloget: 2 sekunder).
  const crops = iMappen
    .filter((v) => v.crop && v.crop !== 'free' && (v.effective_file_id ?? v.file_id) !== master?.file_id)
    .map((v) => ({
      format: v.crop,
      versionId: v.id,
      rel: v.rel_path,
      foraeldet: Boolean(master && master.mtime > v.mtime + 2000),
    }));
  // Minus spoerger foerst i en dialog, der viser hele kaeden der fjernes.
  const sletCrop = async (c) => {
    try {
      setSlet({ c, filer: await invoke('crop:kaede', { versionId: c.versionId }) });
    } catch (err) {
      onError(err);
    }
  };
  const bekraeftSlet = async ({ slaaFra = false } = {}) => {
    const { filer } = slet;
    setSlet(null);
    try {
      await invoke('crop:delete', { versionId: slet.c.versionId, slaaFra });
      onError(`Moved ${filer.length} file${filer.length === 1 ? '' : 's'} to the Trash`);
    } catch (err) {
      onError(err);
    }
  };
  const meta = `${formatBytes(masterVersion?.size ?? row.size)} · Last edit ${formatDate(master?.mtime ?? row.mtime)}`
    + `${row.series_name ? ` · Series: ${row.series_name}` : ''}`;

  const iArbejde = row.rel_path.startsWith('Approved/');
  const iEdits = /^Approved\/[^/]+\/Edits\//.test(row.rel_path);
  const kandidat = row.rating === 'kandidat';
  const rolle = /^Approved\/[^/]+\/Original\//.test(row.rel_path) ? 'Original' : iEdits ? 'Edits' : null;
  // Edit paa originalen: en anden fil i vaerkets Edits bliver originalen.
  // Med én er det den; med flere vaelger Stef i en dialog.
  const editFiler = versions.filter((v) => v.present !== 0 && /^Approved\/[^/]+\/Edits\//.test(v.rel_path));
  const goerTilEdit = () => {
    if (editFiler.length === 1) invoke('work:goerTilOriginal', { versionId: editFiler[0].id }).catch(onError);
    else if (editFiler.length > 1) setNyOriginal(editFiler);
  };
  const PROGRAMMER = [['Luminar Neo', 'neo'], ['Topaz Photo AI', 'tp'], ['Photoshop', 'ps']];
  const installeret = new Set(editors.map((e) => e.label));

  return (
    <aside className="inspector">
      {/* Inspektoeren viser det aktive billede og kun de vaerktoejer, den
          fase man er i, har brug for. */}
      {selectedCount > 1 && (
        <div className="bunke">
          <h4>{selectedCount} selected</h4>
          {fase === 1 && <p className="tom">The rating applies to the active image only.</p>}
          {(fase === 5 || fase === 6) && activeKeyword && (
            <div className="knapraekke">
              <button
                className="fjern-fra-noegleord"
                onClick={() => act.removeKeywordFromSelected(activeKeyword)}
                title={`Remove the keyword "${activeKeyword}" from the selected images`}
              >
                Remove «{activeKeyword}» from all {selectedCount}
              </button>
            </div>
          )}
        </div>
      )}
      {/* Stort i Sort, hvor billederne bedoemmes; ellers er en lille
          forhaandsvisning nok. */}
      {/* I Product staar forhaandsvisningen i hoejre kolonne, ved shoppen. */}
      {!shopNode && (
      <div className={fase === 1 ? 'stor-preview' : 'stor-preview lille-preview'}>
        <img src={thumbUrl(row.file_id, row.mtime, fase === 1 ? 2048 : 512, row.rotation)} alt={fileName(row.rel_path)} />
      </div>
      )}
      {/* Manuel drejning er fjernet (0.81.0). Et billede der allerede er
          drejet, beholder det, og Reset kan fjerne det. */}
      {fase <= 2 && row.rotation ? (
      <div className="knapraekke drej">
        <button className="lille" onClick={() => act.rotate(0)} title="Remove the rotation saved on this image and go back to the automatic one">Reset rotation</button>
      </div>
      ) : null}
      <h3 title={row.rel_path}>{fileName(row.rel_path)}</h3>
      <p className="detaljer">
        {formatBytes(row.size)} · Last edit {formatDate(row.mtime)}
        {row.series_name ? ` · Series: ${row.series_name}` : ''}
      </p>

      {fase === 1 && (
        <>
          {/* Titlen er filnavnet til foerste bindestreg; den bliver vaerkets
              mappe, naar billedet godkendes. Et kasseret billede har ingen. */}
          {row.rating !== 'kasseret' && selectedCount <= 1 && (
            <div className="vaerk">
              <VaerkNavn key={row.image_id} imageId={row.image_id} onError={onError} />
            </div>
          )}
          <h4>Rating</h4>
          <div className="knapraekke">
          <button
            className={row.rating === 'godkendt' ? 'aktiv-godkendt' : ''}
            onClick={() => act.setRating('godkendt')}
          >
            Approved
          </button>
          <button
            className={row.rating === 'kandidat' ? 'aktiv-kandidat' : ''}
            onClick={() => act.setRating('kandidat')}
            title="Good subject, but needs editing before it can be decided"
          >
            Candidate
          </button>
          <button
            className={row.rating === 'kasseret' ? 'aktiv-kasseret' : ''}
            onClick={() => act.setRating('kasseret')}
          >
            Discarded
          </button>
          <button onClick={() => act.setRating('ubedomt')}>Clear</button>
          </div>
          {/* En kandidats redigering kan smides ud for sig (X goer det samme). */}
          {erEditFil(row.rel_path) && selectedCount <= 1 && (
            <div className="knapraekke">
              <button onClick={act.sletEdit} title="Move only this edit to the Trash. The candidate and its other edits stay (shortcut X).">Delete this edit</button>
            </div>
          )}
        </>
      )}

      {fase === 2 && (
        <>
          {kandidat && (
            <p className="tom kandidat-note">
              A candidate: edit it to decide whether it is good enough. It moves on to Crop once it is approved.
            </p>
          )}
          <div className="vaerk">
            <VaerkNavn key={row.image_id} imageId={row.image_id} onError={onError} />
          </div>
          <h4>Edits</h4>
          <p className="tom">
            {row.editor ? `Edited in ${row.editor}.` : iEdits ? 'An edit. The program is not in the file name.' : kandidat ? 'The candidate.' : 'The original.'}
          </p>
          <p className="tom">
            {kandidat
              ? 'Luminar Neo opens the file itself; export your result next to it in Candidate. Topaz Photo AI and Photoshop get a copy next to it with the program\'s ending (-tp, -ps). The edits follow the candidate when it is approved or discarded.'
              : 'Luminar Neo opens the file itself; export your result to the work\'s Edits folder. Topaz Photo AI and Photoshop get a copy in Edits with the program\'s ending (-tp, -ps); save your result in Edits too.'}
          </p>
          <div className="knapraekke">
            {PROGRAMMER.map(([navn, endelse]) => (
              <button
                key={navn}
                disabled={!installeret.has(navn)}
                onClick={() => act.sendToEditor(navn)}
                title={installeret.has(navn)
                  ? (navn === 'Luminar Neo'
                    ? 'Open this file in Luminar Neo, without a copy. Export your result to the work\'s Edits folder.'
                    : `Copy this file to Edits as …-${endelse}, and open the copy in ${navn}`)
                  : `${navn} was not found in Applications`}
              >
                {navn}
              </button>
            ))}
            <button className="lille" onClick={act.editInOther} title="Open the file in another program, without a copy">Other app …</button>
            <button
              className="lille vis-i-finder"
              onClick={act.reveal}
              title={kandidat ? 'Show this file in Finder, in Candidate where its edits go' : 'Show this file in Finder, in the work\'s folder'}
            >
              Show in Finder
            </button>
          </div>
          {!kandidat && <p className="tom">Mark as edited in{selectedCount > 1 ? ` (all ${selectedCount} selected)` : ''}:</p>}
          {!kandidat && <div className="knapraekke">
            {[...new Set([...statusNavne, ...(row.editor ? [row.editor] : [])])].map((navn) => (
              <button
                key={navn}
                className={`lille ${row.editor === navn ? 'aktiv-redigeres' : ''}`}
                onClick={() => act.setEditor(row.editor === navn ? null : navn)}
                title={row.editor === navn ? 'Click to clear the status' : `Mark as edited in ${navn}`}
              >
                {navn}
              </button>
            ))}
          </div>}

          {/* En kandidat bedoemmes her: godkendt bliver den et vaerk, med
              redigeringerne i Edits; kasseret gaar den med dem til Discarded. */}
          {kandidat && (
            <>
              <h4>Decide</h4>
              <div className="knapraekke">
                <button className="primaer" onClick={() => act.setRating('godkendt')} title="It is good enough: it becomes a work, and its edits go in the work's Edits folder (shortcut A)">Approve</button>
                <button className="fare" onClick={() => act.setRating('kasseret')} title={erEditFil(row.rel_path) ? 'Not good enough: the candidate goes to Discarded with its edits' : 'Not good enough: it goes to Discarded with its edits (shortcut X)'}>Discard</button>
                {erEditFil(row.rel_path) && selectedCount <= 1 && (
                  <button onClick={act.sletEdit} title="Move only this edit to the Trash. The candidate and its other edits stay (shortcut X).">Delete this edit</button>
                )}
              </div>
            </>
          )}
          {!kandidat && (
          <>
          {/* Filens rolle i vaerket: originalen, en redigering eller den
              der skal vaere masteren. Original bytter plads med den fil, der
              er originalen nu, saa der altid er én original. */}
          <h4>This file is</h4>
          <div className="knapraekke rolle-valg">
            <button
              className={rolle === 'Original' ? 'aktiv-rolle' : ''}
              disabled={rolle === 'Original' || selectedCount > 1}
              onClick={() => invoke('work:goerTilOriginal', { versionId: row.version_id }).catch(onError)}
              title={rolle === 'Original' ? 'This file is the original' : 'Make this file the original. The current original moves to Edits.'}
            >
              Original
            </button>
            <button
              className={rolle === 'Edits' ? 'aktiv-rolle' : ''}
              disabled={rolle !== 'Original' || !editFiler.length || selectedCount > 1}
              onClick={goerTilEdit}
              title={rolle === 'Edits' ? 'This file is an edit in Edits'
                : rolle === 'Original' && editFiler.length ? 'Make this file an edit. It moves to Edits, and another file becomes the original.'
                  : rolle === 'Original' ? 'The work has no other file to make the original' : 'Only a file in the work can be an edit'}
            >
              Edit
            </button>
            <button
              onClick={act.makeMaster}
              title="The last step here: copies the file to Masters, named after the work. The work then moves on to Crop."
            >
              Master
            </button>
          </div>
          <p className="tom">Master is the last step here: the work then moves on to Crop.</p>

          <h4>Discard</h4>
          <div className="knapraekke">
            {erEditFil(row.rel_path) && selectedCount <= 1 && (
              <button onClick={act.sletEdit} title="Move only this edit to the Trash. The original and the other edits stay (shortcut X).">Delete this edit</button>
            )}
            <button onClick={act.discardWork} title={erEditFil(row.rel_path) ? 'The original goes to Discarded, and the edits go to the Trash' : 'The original goes to Discarded, and the edits go to the Trash (shortcut X)'}>Discard work</button>
          </div>
          </>
          )}
        </>
      )}

      {(fase === 5 || fase === 6) && (
        <>
          <WorkPanel
            key={row.image_id}
            row={row}
            versions={versions}
            tekstRev={tekstRev}
            hasKey={hasKey}
            shop={shop}
            onShop={onShop}
            onError={onError}
            shopNode={shopNode}
            valgteVaerker={valgteVaerker}
          >
            <h4>Series</h4>
            {/* Serien kommer kun fra titlen: et vaerk hvis titel slutter paa
                01-04 er i serien med navnet foran, naar mindst to deler det. */}
            <p className="vaerk-note">
              {row.series_name
                ? `${row.series_name}, from the title. A new title changes the series.`
                : 'Not in a series. A work is in a series when its title ends in 01, 02, 03 or 04 and another work has the same name in front.'}
            </p>

            <h4>Keywords</h4>
            {activeKeyword && keywords.some((k) => k.word === activeKeyword) && (
              <div className="knapraekke">
                <button
                  className="fjern-fra-noegleord"
                  onClick={() => fjernOrd(activeKeyword)}
                  title={`Remove this image from the keyword "${activeKeyword}"`}
                >
                  Does not belong to «{activeKeyword}»
                </button>
              </div>
            )}
            <div className="chips">
              {keywords.map((k) => (
                <span
                  key={k.word}
                  className={`chip ${k.manual ? 'manuel' : ''}`}
                  title={k.manual ? 'Your own keyword' : 'Automatic keyword'}
                >
                  {k.word}
                  <button className="chip-fjern" onClick={() => fjernOrd(k.word)} title="Remove keyword">×</button>
                </span>
              ))}
              {keywords.length === 0 && <span className="tom">No keywords yet</span>}
            </div>
            {keywords.length > 0 && (
              <p className="tom kw-forklaring">
                <span className="chip-farve manuel">Coloured</span> words are your own; the others come from Claude.
              </p>
            )}
            <div className="knapraekke">
              <OrdFelt
                value={nytOrd}
                onChange={setNytOrd}
                onAdd={(ord) => tilfoejOrd(ord)}
                har={keywords.map((k) => k.word)}
              />
              <button className="lille" onClick={() => tilfoejOrd()}>Add</button>
            </div>
            <div className="knapraekke">
              <button
                className="lille"
                disabled={!hasKey}
                title={hasKey
                  ? 'Send this work\'s master and crops to Claude again with the current rules. Claude\'s keywords are replaced; your own stay.'
                  : 'Add your Claude API key under Help first'}
                onClick={async () => {
                  try {
                    const res = await invoke('kw:analyseWork', { imageId: row.image_id });
                    onShop(`Sent ${res.antal} file${res.antal === 1 ? '' : 's'} to Claude. The keywords update when it is done; the cost is shown under Keywords in the sidebar.`);
                  } catch (err) { onError(err); }
                }}
              >
                Analyse again
              </button>
            </div>
          </WorkPanel>
        </>
      )}

      {/* En beskaering lavet af en gammel udgave af masteren, en
          forstoerrelse af en gammel beskaering eller en gammel printfil. */}
      {fase === 4 && foraeldetTekster(row.foraeldet).length > 0 && (
        <ul className="foraeldet-liste">
          {foraeldetTekster(row.foraeldet).map((t) => <li key={t}>{t}</li>)}
        </ul>
      )}

      {/* Crop: beskaeringen staar midt i vinduet, for vaerkets master. */}
      {fase === 3 && cropNode && createPortal(
        iMaster(row.rel_path) && row.crop ? (
          <CropVisning
            navn={<VaerkNavn key={row.image_id} imageId={row.image_id} onError={onError} />}
            row={row}
            crop={crops.find((c) => c.versionId === row.version_id)}
            onFinder={() => invoke('img:openWorkFolder', { versionId: row.version_id }).catch(onError)}
          />
        ) : master
          ? (
            <CropModal
              key={master.file_id}
              navn={<VaerkNavn key={row.image_id} imageId={row.image_id} onError={onError} />}
              inline
              row={master}
              crops={crops}
              meta={meta}
              onFinder={() => invoke('img:openWorkFolder', { versionId: master.version_id }).catch(onError)}
              onSletCrop={sletCrop}
              fra={formaterFra}
              onFra={(f, af) => {
                invoke('work:saetFormatFra', { imageId: row.image_id, format: f, fra: af })
                  .then(setFormaterFra)
                  .catch(onError);
              }}
              onClose={() => {}}
              onDone={onError}
              onError={onError}
            />
          )
          : <p className="tom crop-tom">Select a work to crop its master.</p>,
        cropNode
      )}
      {nyOriginal && createPortal(
        <NyOriginalDialog
          filer={nyOriginal}
          onCancel={() => setNyOriginal(null)}
          onOk={(v) => { setNyOriginal(null); invoke('work:goerTilOriginal', { versionId: v.id }).catch(onError); }}
        />,
        document.body
      )}
      {fase === 3 && slet && createPortal(
        <SletCropDialog slet={slet} onCancel={() => setSlet(null)} onOk={bekraeftSlet} />,
        document.body
      )}

      {/* Fase 4: én linje pr. beskaering. Forstoerrelsen (-giga) hoerer til
          beskaeringen, og printfilen laves af den, af sig selv. */}
      {fase === 4 && (
        <>
          <div className="vaerk">
            <VaerkNavn key={row.image_id} imageId={row.image_id} onError={onError} />
          </div>
          <h4>Enlargement</h4>
          <GigapixelMaal row={row} dataRev={dataRev} onBredde={setGigaBredde} onError={onError} />
          <p className="tom">
            {row.forstoerrelse
              ? `${row.forstoerrelse.split('/').pop()} in Edits.`
              : 'Not enlarged yet. Send the crop to Gigapixel; the copy goes in Edits with -giga in its name. Save the enlargement over it, and the app makes the print file.'}
          </p>
          {formatAntal && (
            <div className="knapraekke format-valg" title="Select every crop in this format, to send them to Gigapixel with the same setting">
              {formatAntal.map(([f, n]) => (
                <button key={f} className="lille" disabled={!n} onClick={() => onVaelgFormat?.(f)}>
                  {f}{n ? <span className="antal">{n}</span> : null}
                </button>
              ))}
            </div>
          )}
          <div className="knapraekke">
            <button
              className="primaer"
              disabled={!installeret.has('Topaz Gigapixel')}
              onClick={() => {
                // Bredden paa udklipsholderen, klar til Cmd+V i Gigapixel.
                if (gigaBredde) invoke('app:copy', { text: String(gigaBredde) }).catch(() => {});
                act.sendToEditor('Topaz Gigapixel');
              }}
              title={installeret.has('Topaz Gigapixel')
                ? 'Copy the crop (or all the selected crops) to Edits as …-giga, and open the copies in Gigapixel'
                : 'Topaz Gigapixel was not found in Applications'}
            >
              {selectedCount > 1 ? 'Enlarge the selected in Gigapixel' : 'Enlarge in Gigapixel'}
            </button>
          </div>

          <h4>Print file</h4>
          <p className="tom">
            {row.printfil
              ? `${row.printfil.rel.split('/').pop()} · ${formatBytes(row.printfil.bytes)}`
              : 'Made by itself when the enlargement is saved.'}
          </p>
          <p className="tom">A JPEG at quality 95 in sRGB at full size, marked 300 DPI, in the work&apos;s Print files folder, made from the largest -giga file, and under Prodigi&apos;s 300 MB. The format is always in its name (Desert 3-2.jpg), and the file is exactly that format. Prodigi&apos;s ICC profiles are for proofing and are not put in the file.</p>
          <div className="knapraekke">
            {row.forstoerrelse && (
              <button
                className="primaer"
                onClick={act.makePrintFiles}
                title="Make the print file again from the enlargement. An old print file with the same name is replaced."
              >
                {selectedCount > 1 ? `Make print files (${selectedCount})` : row.printfil ? 'Make print file again' : 'Make print file'}
              </button>
            )}
            {row.printfil && (
              <button
                onClick={() => invoke('img:openWorkFolder', { versionId: row.version_id, del: 'Print files' }).catch(onError)}
              >
                Open Print files
              </button>
            )}
          </div>
          {row.crop && row.crop !== 'free' && !row.giga && <KantKort row={row} />}
          <ProductStatus imageId={row.image_id} dataRev={dataRev} />
        </>
      )}

      {/* I Edit staar Show in Finder ved programmerne under Edits, og i Product og Shop
          under shopknapperne i hoejre kolonne. */}
      {fase !== 2 && !shopNode && (
      <div className="knapraekke">
        {iArbejde ? (
          <button
            onClick={() => invoke('img:openWorkFolder', { versionId: row.version_id }).catch(onError)}
            title="Open the work's folder with Original, Edits, Master and Print files"
          >
            Show in Finder
          </button>
        ) : (
          <button onClick={act.reveal}>Show in Finder</button>
        )}
      </div>
      )}
    </aside>
  );
}

// Hvad der mangler, foer vaerket kommer i Product. Kanterne er ikke et krav.
function ProductStatus({ imageId, dataRev }) {
  const [svar, setSvar] = useState(null);
  useEffect(() => {
    let live = true;
    setSvar(null);
    invoke('catalog:hvorforIkkeProduct', { imageId }).then((s) => { if (live) setSvar(s); }).catch(() => {});
    return () => { live = false; };
  }, [imageId, dataRev]);
  if (!svar || svar.iShoppen) return null;
  return (
    <div className={`product-status ${svar.klar ? 'klar' : ''}`}>
      <h4>{svar.klar ? '✓ Ready for Product' : 'Not in Product yet'}</h4>
      {!svar.klar && <ul>{svar.grunde.map((g) => <li key={g}>{g}</li>)}</ul>}
    </div>
  );
}

// Det tal der skal skrives ind i Gigapixel: bredden i pixels, og hvor mange
// gange beskaeringen skal forstoerres, for det stoerste print ved 300 DPI.
function GigapixelMaal({ row, dataRev, onBredde, onError }) {
  const [info, setInfo] = useState(null);
  const [kopieret, setKopieret] = useState(false);
  useEffect(() => {
    let aktuel = true;
    setInfo(null);
    const g = row.giga_fil;
    const filer = [{ id: row.file_id, mtime: row.mtime }, ...(g ? [{ id: g.id, mtime: g.mtime }] : [])];
    invoke('print:maal', { filer })
      .then((res) => {
        const token = row.crop ? row.crop.replace(':', '-') : null;
        if (aktuel) setInfo({ krop: res.maal?.[row.file_id], giga: g ? res.maal?.[g.id] : null, cm: token ? res.langsider?.[token] : null });
      })
      .catch(() => {});
    return () => { aktuel = false; };
  }, [row.file_id, row.mtime, row.giga_fil?.id, row.giga_fil?.mtime, dataRev]);
  const maal = info ? gigapixelMaal(row.crop ? row.crop.replace(':', '-') : null, info.cm) : null;
  useEffect(() => { onBredde?.(maal ? maal.bredde : null); }, [maal?.bredde]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!maal) {
    return null;
  }
  const kopier = () => {
    invoke('app:copy', { text: String(maal.bredde) })
      .then(() => { setKopieret(true); setTimeout(() => setKopieret(false), 1500); })
      .catch(onError);
  };
  const gange = info.krop ? maal.bredde / info.krop.bredde : null;
  // Er forstoerrelsen i Edits stoerre end beskaeringen, rammer den saa maalet?
  const g = info.giga;
  const forstoerret = g && info.krop && g.bredde * g.hoejde > info.krop.bredde * info.krop.hoejde;
  const status = forstoerret ? forstoerrelseStatus(g, maal) : null;
  return (
    <>
    {status === 'stor' && (
      <p className="kant-advarsel forstoerrelse-status for-stor">
        ✕ Too large: the enlargement is {g.bredde} × {g.hoejde}. Enlarge the crop again to {maal.bredde} px wide; no print file is made from it.
      </p>
    )}
    {status === 'lille' && (
      <p className="kant-advarsel forstoerrelse-status">
        ○ Too small: the enlargement is {g.bredde} × {g.hoejde}. Enlarge the crop again to {maal.bredde} px wide.
      </p>
    )}
    {status === 'ok' && <p className="tom forstoerrelse-status ok">✓ Enlarged to the target ({g.bredde} × {g.hoejde}).</p>}
    <p className="gigapixel-maal">
      Set the width to{' '}
      <button className="kopier-tal" onClick={kopier} title="Copy the number">{maal.bredde}</button>
      {' '}px{kopieret && <span className="kopieret"> Copied</span>} ({maal.bredde} × {maal.hoejde}
      {gange ? `, ×${gange.toFixed(2)}` : ''}) for the largest print, {info.cm} cm on the long side, at 300 DPI.
    </p>
    </>
  );
}

// Feltet til et nyt keyword: forslag fra de ord der allerede er brugt i
// biblioteket, dem der begynder med det skrevne foerst, ellers de mest
// brugte. Pilene vaelger, Enter eller Tab tilfoejer, Escape lukker. Et nyt
// ord kan stadig skrives og tilfoejes med Enter.
function OrdFelt({ value, onChange, onAdd, har }) {
  const [alle, setAlle] = useState(null);
  const [aaben, setAaben] = useState(false);
  const [valgt, setValgt] = useState(-1);
  const hent = () => {
    if (!alle) invoke('kw:top', { limit: 20000 }).then((l) => setAlle(l || [])).catch(() => setAlle([]));
  };
  const q = value.trim().toLowerCase();
  const harSet = new Set(har.map((w) => w.toLowerCase()));
  const forslag = q
    ? (alle || [])
      .filter((k) => k.word.toLowerCase().includes(q) && !harSet.has(k.word.toLowerCase()))
      .sort((a, b) => (Number(b.word.toLowerCase().startsWith(q)) - Number(a.word.toLowerCase().startsWith(q)))
        || b.antal - a.antal || a.word.localeCompare(b.word))
      .slice(0, 8)
    : [];
  const vis = aaben && forslag.length > 0;
  const tilfoej = (ord) => {
    onAdd(ord);
    setValgt(-1);
    setAlle(null); // tallene aendres; hentes igen naeste gang
  };
  return (
    <span className="kw-felt">
      <input
        value={value}
        placeholder="Add keyword"
        onFocus={() => { hent(); setAaben(true); }}
        onBlur={() => setTimeout(() => setAaben(false), 150)}
        onChange={(e) => { onChange(e.target.value); setAaben(true); setValgt(-1); hent(); }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && vis) { e.preventDefault(); setValgt((i) => Math.min(forslag.length - 1, i + 1)); }
          else if (e.key === 'ArrowUp' && vis) { e.preventDefault(); setValgt((i) => Math.max(-1, i - 1)); }
          else if (e.key === 'Escape' && vis) { e.preventDefault(); e.stopPropagation(); setAaben(false); }
          else if (e.key === 'Tab' && vis) { e.preventDefault(); tilfoej(forslag[Math.max(0, valgt)].word); }
          else if (e.key === 'Enter') { e.preventDefault(); tilfoej(vis && valgt >= 0 ? forslag[valgt].word : value); }
        }}
      />
      {vis && (
        <ul className="kw-forslag" role="listbox">
          {forslag.map((k, i) => (
            <li
              key={k.word}
              role="option"
              aria-selected={i === valgt}
              className={i === valgt ? 'valgt' : ''}
              onMouseDown={(e) => { e.preventDefault(); tilfoej(k.word); }}
              onMouseEnter={() => setValgt(i)}
            >
              <span>{k.word}</span>
              <span className="tom">{k.antal}</span>
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}

// Edit paa originalen, naar vaerket har flere redigeringer: hvilken af dem
// bliver originalen. Pilene flytter markeringen, Enter vaelger den.
function NyOriginalDialog({ filer, onCancel, onOk }) {
  const [valgt, setValgt] = useState(0);
  useEffect(() => {
    const taste = (e) => {
      e.stopImmediatePropagation();
      if (e.key === 'Escape') onCancel();
      if (e.key === 'Enter') { e.preventDefault(); onOk(filer[valgt]); }
      if (e.key === 'ArrowDown') { e.preventDefault(); setValgt((i) => Math.min(filer.length - 1, i + 1)); }
      if (e.key === 'ArrowUp') { e.preventDefault(); setValgt((i) => Math.max(0, i - 1)); }
    };
    window.addEventListener('keydown', taste, true);
    return () => window.removeEventListener('keydown', taste, true);
  }, [filer, valgt, onCancel, onOk]);
  return (
    <div className="dialog-bag" onClick={onCancel}>
      <div className="dialog" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <h3>Which file becomes the original?</h3>
        <p>The original moves to Edits, and the file you choose becomes the original.</p>
        <ul className="dialog-filer ny-original">
          {filer.map((f, i) => (
            <li key={f.id} title={f.rel_path}>
              <label>
                <input type="radio" name="ny-original" checked={i === valgt} onChange={() => setValgt(i)} />
                {' '}{fileName(f.rel_path)}
              </label>
            </li>
          ))}
        </ul>
        <div className="knapraekke dialog-knapper">
          <button onClick={onCancel}>Cancel</button>
          <button className="primaer" onClick={() => onOk(filer[valgt])}>Make original</button>
        </div>
      </div>
    </div>
  );
}

// Dialogen foer minus fjerner en beskaering: hvilke filer der gaar i
// papirkurven, og hvad det betyder.
const ART = { crop: 'The crop in Masters', giga: 'Enlargement in Edits', print: 'Print file' };
// onOk faar { slaaFra }: med hak slaas formatet fra for vaerket, saa det
// ikke foreslaas igen (slaaet til fra start).
export function SletCropDialog({ slet, onCancel, onOk }) {
  const [slaaFra, setSlaaFra] = useState(true);
  const slaaFraRef = useRef(slaaFra);
  slaaFraRef.current = slaaFra;
  useEffect(() => {
    // Escape fortryder, Enter bekraefter, og ingen anden genvej slipper igennem.
    const taste = (e) => {
      e.stopImmediatePropagation();
      if (e.key === 'Escape') onCancel();
      if (e.key === 'Enter') { e.preventDefault(); onOk({ slaaFra: slaaFraRef.current }); }
    };
    window.addEventListener('keydown', taste, true);
    return () => window.removeEventListener('keydown', taste, true);
  }, [onCancel, onOk]);
  return (
    <div className="dialog-bag" onClick={onCancel}>
      <div className="dialog" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <h3>Remove the {slet.c.format} crop?</h3>
        <p>These files go to the Trash:</p>
        <ul className="dialog-filer">
          {slet.filer.map((f) => (
            <li key={f.rel} title={f.rel}>
              <span className="tom">{ART[f.art]}</span> {fileName(f.rel)}
            </li>
          ))}
        </ul>
        <label className="dialog-valg">
          <input type="checkbox" checked={slaaFra} onChange={(e) => setSlaaFra(e.target.checked)} />
          Turn off {slet.c.format} for this work (it is not suggested again)
        </label>
        <p className="tom">
          {slaaFra
            ? `${slet.c.format} is turned off; click it in Crop to turn it on again.`
            : `The ${slet.c.format} format can then be cropped again.`}
          {' '}Files in the Trash can be put back from Finder.
        </p>
        <div className="knapraekke dialog-knapper">
          <button onClick={onCancel}>Cancel</button>
          <button className="fare" onClick={() => onOk({ slaaFra })}>Move to Trash</button>
        </div>
      </div>
    </div>
  );
}

// Crop: en beskaering valgt i filmstriben vises stort, uden ramme og greb.
// Formaterne og Save crop hoerer til masteren.
function CropVisning({ row, crop, onFinder, navn = null }) {
  return (
    <div className="crop-inline crop-visning">
      <div className="crop-vindue">
        <div className="crop-top">
          {navn}
          <strong title={row.rel_path}>{fileName(row.rel_path)}</strong>
          <span className={`badge beskaering ${crop?.foraeldet ? 'foraeldet' : ''}`}>{row.crop}</span>
          <span className="detaljer crop-meta">
            {formatBytes(row.size)} · Last edit {formatDate(row.mtime)}
            {row.series_name ? ` · Series: ${row.series_name}` : ''}
          </span>
          <button className="crop-finder" onClick={onFinder}>Show in Finder</button>
        </div>
        {crop?.foraeldet && (
          <p className="crop-visning-advarsel">
            This crop is older than the master. Remove it with the minus on the master&apos;s {row.crop} button and crop it again.
          </p>
        )}
        <div className="crop-scene crop-visning-scene">
          <img src={thumbUrl(row.file_id, row.mtime, 2048, row.rotation)} alt={fileName(row.rel_path)} draggable={false} />
        </div>
        <p className="tom crop-visning-hjaelp">Select the master in the filmstrip to crop again.</p>
      </div>
    </div>
  );
}

