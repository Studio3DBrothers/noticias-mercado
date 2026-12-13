// Arma el sitio público de GitHub Pages: VALIDA y copia SOLO los archivos que usan las apps (lista blanca).
// NO firma: este script corre en un job SIN la clave. La firma la hace otro job, con código escrito en el workflow
// (.github/workflows/publicar-firmado.yml), que nunca ejecuta código del repo.
// Uso: node .github/scripts/sitio.mjs <carpeta-de-salida>
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const salida = process.argv[2];
if (!salida) throw new Error('Falta la carpeta de salida');
const falla = (m) => {
  console.error('ERROR: ' + m);
  process.exit(1);
};
const aviso = (m) => console.log('AVISO: ' + m);
/** Solo archivos comunes: un symlink podría hacer publicar algo de fuera del repo. */
/** Carpeta real (no symlink): si no existe, false. */
const carpeta = (d) => {
  if (!existsSync(d)) return false;
  const st = lstatSync(d);
  if (st.isSymbolicLink()) falla('symlink (no se publica): ' + JSON.stringify(d));
  if (!st.isDirectory()) falla('no es carpeta: ' + JSON.stringify(d));
  return true;
};
const comun = (f) => {
  if (!existsSync(f)) return false;
  const st = lstatSync(f);
  if (st.isSymbolicLink()) falla('symlink (no se publica): ' + JSON.stringify(f));
  return st.isFile();
};

// ── 1. Validación de noticias.json (mismas reglas que la app: noticias.ts) ──
const MAX_BYTES = 1_000_000;
/** El reloj del runner es confiable: margen chico (el de 36 h es para el reloj del teléfono). */
const FUTURO_MS = 2 * 3600_000;
if (!comun('noticias.json')) falla('falta noticias.json');
const crudo = readFileSync('noticias.json');
if (crudo.length > MAX_BYTES) falla('noticias.json pesa más de 1 MB');
let hoja;
try {
  hoja = JSON.parse(crudo.toString('utf8'));
} catch {
  falla('noticias.json no es JSON válido');
}
if (hoja?.formato !== 'noticias-mercado/1') falla('noticias.json: formato desconocido');
const gen = Date.parse(hoja.generado);
if (!Number.isFinite(gen)) falla('noticias.json: "generado" no es una fecha');
if (gen > Date.now() + FUTURO_MS) falla('noticias.json: "generado" está en el futuro (' + JSON.stringify(hoja.generado) + ')');
if (!Array.isArray(hoja.noticias) || !hoja.noticias.length) falla('noticias.json: sin noticias');
// Mismo patrón que la app (máx. 41 caracteres antes de .png, como /^[a-z0-9][a-z0-9-]{0,40}\.png$/) y que el firmador (solo se firman hoja*.png): si no, la imagen quedaría sin firma.
const imagen = typeof hoja.hoja === 'string' && /^hoja[a-z0-9-]{0,37}\.png$/.test(hoja.hoja) ? hoja.hoja : '';
if (hoja.hoja && !imagen) falla('noticias.json: nombre de imagen inválido (tiene que ser hoja*.png)');
if (imagen && !comun(imagen)) falla('falta la imagen que nombra noticias.json: ' + imagen);
// Links: la app descarta la noticia con un link fuera de su lista; acá solo se avisa (no se frena la hoja del día por un link).
const DOMINIOS = ['ambito.com', 'infobae.com', 'lanacion.com.ar', 'cronista.com', 'iprofesional.com', 'clarin.com', 'baenegocios.com', 'perfil.com', 'eleconomista.com.ar', 'forbesargentina.com', 'bloomberglinea.com', 'bcra.gob.ar', 'indec.gob.ar', 'argentina.gob.ar', 'boletinoficial.gob.ar', 'economia.gob.ar', 'cnv.gov.ar', 'byma.com.ar', 'bymadata.com.ar', 'reuters.com', 'bloomberg.com', 'cnbc.com', 'wsj.com', 'ft.com', 'marketwatch.com', 'barrons.com', 'yahoo.com', 'investing.com', 'nasdaq.com', 'nyse.com', 'apnews.com', 'cnn.com', 'forbes.com', 'fortune.com', 'axios.com', 'stocktitan.net', 'thestreet.com', 'fool.com', '247wallst.com', 'seekingalpha.com', 'zacks.com', 'earningswhispers.com', 'investors.com', 'benzinga.com', 'businesswire.com', 'prnewswire.com', 'globenewswire.com', 'sec.gov', 'federalreserve.gov', 'bls.gov', 'bea.gov', 'treasury.gov', 'coindesk.com', 'cointelegraph.com', 'theblock.co', 'crypto.news', 'infomoney.com.br', 'globo.com', 'cnnbrasil.com.br', 'b3.com.br', 'bcb.gov.br', 'estadao.com.br', 'uol.com.br', 'exame.com', 'moneytimes.com.br'];
for (const n of hoja.noticias) {
  const m = /^https:\/\/([a-z0-9.-]+)(\/|$)/i.exec(String(n?.url || ''));
  const host = m ? m[1].toLowerCase().replace(/^www\./, '') : '';
  if (!host || !DOMINIOS.some((d) => host === d || host.endsWith('.' + d))) aviso('link fuera de la lista de la app (la app no muestra esa noticia): ' + JSON.stringify(String(n?.url ?? '').slice(0, 300)));
}

// ── 2. Lista blanca: lo único que se publica ──
const archivos = new Set(['noticias.json']);
if (imagen) archivos.add(imagen);
const hojas = readdirSync('.').filter((f) => /^hoja-\d{4}-\d{2}-\d{2}\.png$/.test(f)).sort();
for (const f of hojas.slice(-7)) if (comun(f)) archivos.add(f); // las de los últimos días, para quien tenga guardada una anterior
if (comun('hoja.png')) archivos.add('hoja.png');

// Análisis fundamental: se recorre el ÍNDICE con las mismas reglas que la app (fundamentales.ts, validarIndice).
// Todo archivo que nombra un informe válido tiene que existir; si falta, no se publica.
if (carpeta('analisis') && comun('analisis/indice.json')) {
  let indice;
  try {
    indice = JSON.parse(readFileSync('analisis/indice.json', 'utf8'));
  } catch {
    falla('analisis/indice.json no es JSON válido');
  }
  if (indice?.formato !== 'analisis-mercado/1' || !Array.isArray(indice.informes)) falla('analisis/indice.json: formato desconocido');
  archivos.add('analisis/indice.json');
  for (const x of indice.informes.slice(0, 300)) {
    const id = typeof x?.id === 'string' && /^[A-Za-z0-9.-]{3,40}$/.test(x.id) ? x.id : '';
    if (!id || x.carpeta !== 'analisis/' + id + '/') {
      aviso('informe que la app no muestra (id o carpeta inválidos): ' + JSON.stringify(x?.id));
      continue;
    }
    if (!carpeta('analisis/' + id)) falla('falta la carpeta del informe: ' + JSON.stringify('analisis/' + id + '/'));
    for (const f of ['hoja-1.jpg', 'hoja-2.jpg', 'informe.pdf']) {
      const r = x.carpeta + f;
      if (!comun(r)) falla('falta un archivo del Análisis fundamental: ' + JSON.stringify(r));
      archivos.add(r);
    }
  }
} else aviso('sin analisis/indice.json: se publica sin Análisis fundamental');

if (carpeta('logos') && carpeta('logos/color')) for (const f of readdirSync('logos/color')) if (/^[A-Za-z0-9.-]+\.png$/.test(f) && comun(join('logos/color', f))) archivos.add(join('logos/color', f));
if (comun('logos/app.png')) archivos.add('logos/app.png');
if (carpeta('guias')) for (const f of readdirSync('guias')) if (/\.pdf$/.test(f) && comun(join('guias', f))) archivos.add(join('guias', f));

// Lo que sí o sí tiene que estar (si falta, no se publica un sitio incompleto).
for (const f of ['noticias.json', 'guias/control-de-inversiones.pdf', 'guias/maker-control-3d.pdf', 'guias/torneo-poker-club.pdf']) if (!archivos.has(f)) falla('falta un archivo obligatorio: ' + JSON.stringify(f));

// ── 3. Copia ──
for (const f of archivos) {
  mkdirSync(dirname(join(salida, f)), { recursive: true });
  copyFileSync(f, join(salida, f));
}
writeFileSync(join(salida, '.nojekyll'), '');
console.log('Sitio armado (sin firmas):', archivos.size, 'archivos en', salida);
