"use client";

import { useActionState, useId, useState } from "react";
import { saveQueuedVerification } from "../app/actions";
import type { Company } from "../lib/model";

export function VerificationForm({ company }: { company:Pick<Company,"id" | "verification" | "source_urls"> }) {
  const formId = useId();
  const [verification,setVerification] = useState(company.verification);
  const savedSources = company.source_urls.join("\n");
  const [sourceUrls,setSourceUrls] = useState(savedSources);
  const [error,action,pending] = useActionState(saveQueuedVerification,null);
  return <form action={action} className="form-grid verification-form" aria-busy={pending}>
    <input type="hidden" name="id" value={company.id} />
    <input type="hidden" name="expected_status" value={company.verification} />
    <input type="hidden" name="expected_sources" value={savedSources} />
    {error && <p className="flash error" role="alert">{error}</p>}
    <div className="field">
      <label htmlFor={formId + "-status"}>Verification status</label>
      <select id={formId + "-status"} name="verification" value={verification}
        onChange={event => setVerification(event.target.value as Company["verification"])}>
        <option value="unverified">Needs verification</option>
        <option value="partial">Partially verified</option>
        <option value="verified">Verified</option>
      </select>
    </div>
    <div className="field wide">
      <label htmlFor={formId + "-sources"}>Source URLs</label>
      <textarea id={formId + "-sources"} name="source_urls" rows={4} maxLength={6000} value={sourceUrls}
        onChange={event => setSourceUrls(event.target.value)} aria-describedby={formId + "-help"} />
      <small id={formId + "-help"}>Enter one checked URL per line. At least one source is required to mark a prospect verified.</small>
    </div>
    <div className="form-submit">
      <button type="submit" className="button primary" disabled={pending}>{pending ? "Saving review…" : "Save and review next"}</button>
    </div>
  </form>;
}
