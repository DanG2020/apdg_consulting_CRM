"use client";

import Papa from "papaparse";
import { useActionState, useRef, useState } from "react";
import { commitImport, type ImportResult } from "../app/actions";
import { importColumns, importPreview, matchImportColumns, maxCsvBytes, maxImportRows, maxXlsxBytes } from "../lib/import";

const initial:ImportResult = { message:"",errors:[],imported:0,merged:0 };
const suppliedResearchFiles = new Set(["initialprospectpull.xlsx","apdg_prospects_crm_import.csv"]);
const textCell = (value:unknown) => value instanceof Date ? value.toISOString().slice(0,10) : String(value ?? "");
type FileData = { name:string; sheet:string; labels:string[]; records:{position:number; cells:string[]}[] };

export function CsvUpload({ existing }: { existing:{id:string;name:string;city:string;website:string}[] }) {
  const [fileData,setFileData] = useState<FileData|null>(null);
  const [mapping,setMapping] = useState<Record<string,string>>({});
  const [reportedDate,setReportedDate] = useState("");
  const [error,setError] = useState("");
  const [reading,setReading] = useState(false);
  const [submitted,setSubmitted] = useState(false);
  const pickSequence = useRef(0);
  const [result,apply,pending] = useActionState(commitImport,initial);
  const mapped = fileData?.records.map(({cells,position}) => {
    const row = Object.fromEntries(importColumns.map(([key]) => [key,cells[Number(mapping[key] ?? "-1")] ?? ""])) as Record<typeof importColumns[number][0],string>;
    return { ...row,file_name:fileData.name,sheet_name:fileData.sheet,source_row:position,
      researched_on:row.researched_on || reportedDate,source:row.source || "Uploaded prospect research" };
  }) ?? [];
  const preview = importPreview(mapped,existing);
  const ready = preview.filter(row=>!row.issue).length;
  const missing = preview.filter(row=>row.data && !row.data.website).length;

  async function pick(file:File|undefined) {
    const sequence = ++pickSequence.current;
    setError(""); setFileData(null); setMapping({}); setReportedDate(""); setSubmitted(false); setReading(Boolean(file));
    if (!file) return;
    const lowerName = file.name.toLowerCase();
    const workbook = lowerName.endsWith(".xlsx");
    try {
      if (!(workbook || lowerName.endsWith(".csv")) || file.size>(workbook ? maxXlsxBytes : maxCsvBytes) || file.name.length>200) {
        throw new Error("Choose a CSV up to 256 KB or an XLSX workbook up to 512 KB.");
      }
      let raw:string[][];
      if (workbook) {
        const {readSheet} = await import("read-excel-file/browser");
        raw = (await readSheet(file,"Prospects")).map(row=>row.map(textCell));
      } else {
        const parsed = Papa.parse<string[]>(await file.text(),{ delimiter:",",skipEmptyLines:false });
        if (parsed.errors.length) throw new Error("The CSV could not be read. Check commas and quotation marks, then try again.");
        raw = parsed.data;
      }
      const [labels,...lines] = raw;
      const records = lines.map((cells,index)=>({cells,position:index+2})).filter(row=>row.cells.some(value=>value.trim()));
      if (!labels?.some(label=>label.trim()) || records.length<1 || records.length>maxImportRows
        || labels.length>60 || records.some(row=>row.cells.length>labels.length && row.cells.slice(labels.length).some(value=>value.trim()))) {
        throw new Error(`Use a heading row, 1–${maxImportRows} data rows, and no more than 60 columns. Each populated column needs a header position.`);
      }
      if (sequence!==pickSequence.current) return;
      setFileData({name:file.name,sheet:workbook ? "Prospects" : "",labels,records});
      setMapping(matchImportColumns(labels));
      setReportedDate(suppliedResearchFiles.has(lowerName) ? "2026-12-09" : "");
    } catch (cause) {
      if (sequence!==pickSequence.current) return;
      setError(workbook && cause instanceof Error && cause.name==="SheetNotFoundError"
        ? "This workbook needs a worksheet named Prospects. You can also upload the normalized CSV."
        : workbook ? "Could not read the Prospects worksheet. Check the workbook or use the normalized CSV."
          : cause instanceof Error ? cause.message : "Could not read this file.");
    } finally {
      if (sequence===pickSequence.current) setReading(false);
    }
  }

  function sourceRow(row:number) { return fileData?.records[row-1]?.position ?? row; }
  function download(issues:ImportResult["errors"]) {
    const csv = Papa.unparse(issues.map(item=>({...item,row:sourceRow(item.row)})),{escapeFormulae:true});
    const url = URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));
    const link = document.createElement("a");
    link.href=url; link.download="studio-import-errors.csv"; link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }

  return <div className="stack">
    <p className="muted">CSV is preferred. You can also upload an Excel workbook with a Prospects sheet. Review the preview before saving. Imports add prospects to research and leave existing companies and the sales pipeline in place.</p>
    <a className="text-link" href="/lead-import-template.csv" download>Download CSV template</a>
    <label className="field"><span>Prospect file</span><input type="file" accept=".csv,text/csv,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" disabled={pending} onChange={event=>void pick(event.target.files?.[0])}/></label>
    {reading && <p role="status">Reading the file…</p>}
    {error && <p role="alert" className="flash error">{error}</p>}
    {fileData && <>
      <div><strong>{fileData.name}</strong>{fileData.sheet && <p className="muted">{fileData.sheet} worksheet</p>}</div>
      <div className="field">
        <label htmlFor="reported-research-date">Reported research date</label>
        <input id="reported-research-date" type="date" aria-describedby="reported-research-date-hint" value={reportedDate} onChange={event=>setReportedDate(event.target.value)}/>
        <small id="reported-research-date-hint">Review the source date. A reported date does not verify the business or its findings.</small>
      </div>
      <details className="filter-detail"><summary>Review column mapping</summary><div className="form-grid">
        {importColumns.map(([key,label])=><div className="field" key={key}>
          <label htmlFor={`import-column-${key}`}>{label}</label>
          <select id={`import-column-${key}`} value={mapping[key] ?? "-1"} onChange={event=>setMapping({...mapping,[key]:event.target.value})}>
            <option value="-1">Skip this field</option>{fileData.labels.map((name,index)=><option key={index} value={index}>{name || `Column ${index+1}`}</option>)}
          </select>
        </div>)}
      </div></details>
      <p role="status"><strong>{preview.length} rows</strong> · {ready} ready to import · {preview.length-ready} to skip or fix · {missing} without a website</p>
      <div className="table-scroll import-results" tabIndex={0} role="region" aria-label="Import preview"><table>
        <thead><tr><th>Row</th><th>Business</th><th>Area</th><th>Original fit</th><th>Verification</th><th>Review</th></tr></thead>
        <tbody>{preview.map(row=><tr key={row.row}>
          <td>{sourceRow(row.row)}</td><td>{row.data?.name ?? mapped[row.row-1]?.name ?? "Invalid"}<small>{row.data?.website || (row.data && "No website recorded")}</small></td>
          <td>{row.data?.city}</td><td>{row.data?.original_fit || "—"}</td><td>{row.data?.verification==="unverified" ? "Needs verification" : row.data?.verification}</td><td>{row.issue || "Ready"}</td>
        </tr>)}</tbody>
      </table></div>
      <div className="title-actions">
        <form action={apply} onSubmit={()=>setSubmitted(true)}>
          <input type="hidden" name="rows" value={JSON.stringify(mapped)}/>
          <button className="button primary" disabled={pending || !ready || (submitted && result.imported>0)}>{pending ? "Importing…" : "Import prospects"}</button>
        </form>
        {preview.length>ready && <button className="button subtle" type="button" onClick={()=>download(preview.filter(row=>row.issue).map(({row,issue})=>({row,issue})))}>Download preview issues</button>}
      </div>
    </>}
    {submitted && result.message && <div className="flash" role="status">
      <p>{result.message} {result.imported} imported. {result.errors.length} skipped.</p>
      {result.errors.length>0 && <><ul>{result.errors.slice(0,5).map(item=><li key={item.row}>Row {sourceRow(item.row)}: {item.issue}</li>)}</ul><button className="button subtle small" type="button" onClick={()=>download(result.errors)}>Download error report</button></>}
    </div>}
  </div>;
}
