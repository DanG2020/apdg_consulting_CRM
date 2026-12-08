import { LockKeyhole } from "lucide-react";
import { redirect } from "next/navigation";
import { currentSession } from "../../lib/access";
import { localMode, managedConfig } from "../../lib/config";
import { demoTeammates } from "../../lib/demo-teammates";
import { openDemo, signIn } from "../actions";

export default async function Login({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (await currentSession()) redirect("/overview");
  const { error } = await searchParams;
  const demo = localMode();
  return <main id="content" className="login">
    <div className="login-copy">
      <div className="brand"><span className="brand-icon" aria-hidden="true">A</span> APDG Studio</div>
      <div><p className="kicker">Internal operations</p><h1>Client work, from first call to launch.</h1></div>
      <p>APDG Consulting · Ontario</p>
    </div>
    <div className="login-side">
      <div className="login-form">
        <div className="login-icon"><LockKeyhole size={22} aria-hidden="true" /></div>
        <h2>{demo ? "Choose a teammate" : "Sign in to Studio"}</h2>
        <p>{demo ? "Open the local preview as Colby, Adam, or Daniel." : "Access is limited to invited APDG team members."}</p>
        {error && <p className="flash error" role="alert">{error.slice(0,250)}</p>}
        {managedConfig() ? <form action={signIn} className="form-grid">
          <label>Work email<input type="email" name="email" autoComplete="email" required /></label>
          <label>Password<input type="password" name="password" autoComplete="current-password" required /></label>
          <button className="button primary">Sign in</button>
        </form> : demo ? <form action={openDemo} className="form-grid">
          <label>Continue as
            <select name="teammate" defaultValue="" required>
              <option value="" disabled>Select your name</option>
              {demoTeammates.map(teammate => <option key={teammate.key} value={teammate.key}>{teammate.name}</option>)}
            </select>
          </label>
          <p className="local-identity">{demo === "samples" ? "Sample workspace. It contains the previous local records and fixtures." : "Local workspace. Managed sign-in is required for operational use."}</p>
          <button className="button primary">Continue to Studio</button>
        </form> : <p className="local-identity">Studio sign-in is waiting for the private workspace to be configured.</p>}
      </div>
    </div>
  </main>;
}
