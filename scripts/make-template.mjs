// Generates the blank employee master template shipped with the site:
//   public/templates/Furoclav_Employee_Master_Template.xlsx
// Usage: npm run make-template
import ExcelJS from 'exceljs';
import { buildTemplateWorkbook } from '../src/services/excelService.js';

const out = new URL('../public/templates/Furoclav_Employee_Master_Template.xlsx', import.meta.url);
const wb = await buildTemplateWorkbook(ExcelJS);
await wb.xlsx.writeFile(out.pathname);
console.log('Template written:', out.pathname);
