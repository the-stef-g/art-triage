// Som Finder: 1 MB er 1.000.000 bytes, og decimalen er et komma. Ellers
// viste appen 522,2 MB, hvor Finder viste 547,5 MB for den samme fil.
export function formatBytes(n) {
  if (n == null) return '';
  const tal = (x, d) => x.toLocaleString('da-DK', { minimumFractionDigits: d, maximumFractionDigits: d });
  if (n < 1000) return `${n} bytes`;
  if (n < 1e6) return `${tal(n / 1e3, 0)} KB`;
  if (n < 1e9) return `${tal(n / 1e6, 1)} MB`;
  return `${tal(n / 1e9, 2)} GB`;
}

export function formatDate(ms) {
  if (!ms) return '';
  return new Date(ms).toLocaleString('da-DK', {
    year: 'numeric', month: 'short', day: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

export function fileName(relPath) {
  return relPath.split('/').pop();
}

// En edit-fil, der kan slettes for sig: en fil i vaerkets Edits, eller en
// kandidats redigering i Candidate (navnet har en endelse efter foerste
// bindestreg, som vaerkNavnFra i electron/lib/util.mjs). Hovedprocessen
// tjekker det igen, foer noget slettes.
export function erEditFil(relPath) {
  const rel = String(relPath || '');
  if (/^Approved\/[^/]+\/Edits\//.test(rel)) return true;
  if (!rel.startsWith('Candidate/')) return false;
  const navn = fileName(rel);
  const stem = navn.includes('.') ? navn.slice(0, navn.lastIndexOf('.')) : navn;
  const i = stem.indexOf('-');
  if (i <= 0) return false;
  return /\p{L}/u.test(stem.slice(0, i).replace(/[\s_.]+$/, ''));
}

export function folderOf(relPath) {
  const parts = relPath.split('/');
  parts.pop();
  return parts.join('/');
}

// Hvad der er foraeldet i kaeden master -> beskaering -> -giga -> printfil,
// som korte saetninger til Crop og Print.
export function foraeldetTekster(foraeldet) {
  if (!foraeldet) return [];
  const ud = [];
  if (foraeldet.led.includes('master')) {
    const dato = foraeldet.masterMtime
      ? new Date(foraeldet.masterMtime).toLocaleDateString('da-DK', { day: 'numeric', month: 'short' })
      : null;
    ud.push(`The master was changed after this crop was made${dato ? ` (${dato})` : ''}. Crop again.`);
  }
  if (foraeldet.led.includes('giga')) ud.push('The crop was changed after it was enlarged. Enlarge it again.');
  if (foraeldet.led.includes('print')) ud.push('The print file is older than the crop. Make it again.');
  return ud;
}
