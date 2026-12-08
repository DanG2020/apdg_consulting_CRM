"use client";

import Papa from "papaparse";
import { useActionState, useState } from "react";
import { commitImport, type ImportResult } from "../app/actions";
import { importColumns, importPreview, maxCsvBytes, maxImportRows } from "../lib/import";

const initial: ImportResult = { message:"",errors:[],imported:0,merged:0 };
const aliases: Record<string,string[]> = {
  name:["businessname","companyname","company","business"], website:["websiteurl","url","domain"], city:["municipality"],
  source_url:["sourceurl","evidenceurl"], researched_on:["researchdate","researcheddate"], verified_at:["verifiedon","verificationdate"],
  ai_findings:["aifindings"], notes:["notes","researchnotes"],
};
const normalized = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g,"");

export function CsvUpload({ existing }: { existing: { id:string; name: string; city: string; website: string }[] }) {
  const [headers,setHeaders] = useState<string[]>([]);
  const [rows,setRows] = useState<string[][]>([]);
  const [mapping,setMapping] = useState<Record<string,string>>({});
  const [error,setError] = useState("");
  const [merges,setMerges] = useState<Record<number,string>>({});
  const [result, apply, pending] = useActionState(commitImport,initial);
  const mapped = rows.map(row => Object.fromEntries(importColumns.map(([key]) => [key, row[Number(mapping[key] ?? "-1")] ?? ""])));
  const preview = importPreview(mapped,existing);
  const ready = preview.filter(row => !row.issue || (row.matches.length === 1 && row.matches[0].id === merges[row.row])).length;

  async function pick(file: File | undefined) {
    setError(""); setRows([]); setHeaders([]); setMapping({}); setMerges({});
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".csv") || file.size > maxCsvBytes) { setError("Choose a CSV file no larger than 256 KB."); return; }
    const { data,errors } = Papa.parse<string[]>(await file.text(),{ skipEmptyLines:"greedy" });
    const [labels,...records] = data;
    if (errors.length || !labels || records.length === 0 || records.length > maxImportRows || labels.length > 60) {
      setError("Use a valid CSV with a heading row, 1–100 records and no more than 60 columns."); return;
    }
    setHeaders(labels);
    setRows(records);
    setMapping(Object.fromEntries(importColumns.map(([key,label]) => {
      const index = labels.findIndex(name => [normalized(key),normalized(label),...(aliases[key] ?? [])].includes(normalized(name)));
      return [key,index < 0 ? "-1" : String(index)];
    })));
  }

  function download(issues: ImportResult["errors"]) {
    const csv = Papa.unparse(issues, { escapeFormulae:true });
    const url = URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));
    const link = document.createElement("a");
    link.href = url; link.download = "studio-import-errors.csv"; link.click();
    setTimeout(() => URL.revokeObjectURL(url),1000);
  }

  return <div className="stack">
    <p className="muted">Upload up to 100 companies. Check the preview before importing. For a single existing match, you can attach research while keeping the original company and verification record.</p>
    <a className="text-link" href="/lead-import-template.csv" download>Download CSV template</a>
    <label className="field"><span>CSV file</span><input type="file" accept=".csv,text/csv" onChange={event => void pick(event.target.files?.[0])} /></label>
    {error && <p role="alert" className="flash error">{error}</p>}
    {!!headers.length && <>
      <details className="filter-detail"><summary>Review column mapping</summary><div className="form-grid">{importColumns.map(([key,label]) => <label className="field" key={key}><span>{label}</span>
        <select value={mapping[key] ?? "-1"} onChange={event => { setMapping({ ...mapping, [key]:event.target.value }); setMerges({}); }}>
          <option value="-1">Skip this field</option>{headers.map((name,index) => <option key={index} value={String(index)}>{name || `Column ${index+1}`}</option>)}
        </select></label>)}</div></details>
      <p role="status">{ready} ready · {preview.length - ready} need review</p>
      <div className="table-scroll" tabIndex={0} role="region" aria-label="Import preview"><table><thead><tr><th>Row</th><th>Business</th><th>City</th><th>Verification</th><th>Review</th></tr></thead>
        <tbody>{preview.map(row => <tr key={row.row}><td>{row.row}</td><td>{row.data?.name ?? "Invalid"}{row.data?.website && <small>{row.data.website}</small>}</td><td>{row.data?.city}</td><td>{row.data?.verification}</td><td>{row.matches.length === 1 && row.matches[0].id
          ? <select aria-label={`Duplicate action for row ${row.row}`} value={merges[row.row] ?? ""} onChange={event => setMerges({...merges,[row.row]:event.target.value})}><option value="">Skip existing company</option><option value={row.matches[0].id}>Merge research into {row.matches[0].name}</option></select>
          : row.issue || "Ready"}</td></tr>)}</tbody>
      </table></div>
      <div className="title-actions"><form action={apply}><input type="hidden" name="rows" value={JSON.stringify(mapped)} /><input type="hidden" name="merges" value={JSON.stringify(Object.fromEntries(Object.entries(merges).filter(([,value]) => value)))} /><button className="button primary" disabled={pending || !ready}>{pending ? "Importing…" : "Apply import"}</button></form>
        {preview.length > ready && <button className="button subtle" type="button" onClick={() => download(preview.filter(row => row.issue).map(({ row,issue }) => ({ row,issue })))}>Download preview errors</button>}</div>
    </>}
    {result.message && <div className="flash" role="status">
      <p>{result.message} {result.imported} imported. {result.merged} merged. {result.errors.length} skipped.</p>
      {result.errors.length > 0 && <><ul>{result.errors.slice(0,5).map(item => <li key={item.row}>Row {item.row}: {item.issue}</li>)}</ul><button className="button subtle small" type="button" onClick={() => download(result.errors)}>Download error report</button></>}
    </div>}
  </div>;
}
