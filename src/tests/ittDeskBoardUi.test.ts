import fs from 'node:fs';
import path from 'node:path';
let passed = 0, failed = 0;
function check(name: string, ok: boolean, detail = '') { if (ok) { passed++; console.log('  PASS  ' + name); } else { failed++; console.error('  FAIL  ' + name + (detail ? ' -> ' + detail : '')); } }
const read = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf-8');

const railPath = path.resolve(process.cwd(), 'src/components/ittbus/IttDeskNotebookRail.tsx');
check('rail file exists', fs.existsSync(railPath));
const rail = fs.existsSync(railPath) ? read('src/components/ittbus/IttDeskNotebookRail.tsx') : '';
check('rail reads notebook storage', rail.includes('loadNotebookStorage') && rail.includes('saveNotebookStorage'));
check('rail has GST stamp button', rail.includes('+GST Stamp') && rail.includes('getCurrentGstStamp') && rail.includes('insertTextAtRange'));
check('rail footer text', rail.includes('UTF-8 · Auto-ready'));
check('rail empty state', rail.includes('No notes'));
check('rail uses theme tokens only', !/(bg-white|text-slate|bg-slate|border-slate|bg-yellow-)/.test(rail));
check('rail is styled as amber sticky', rail.includes('amber'));

console.log(`\nSummary: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
