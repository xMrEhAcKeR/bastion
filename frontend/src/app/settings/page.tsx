"use client";

import { GITLAB_HOST } from "@/lib/url-utils";
import { ContextBar } from "@/components/ContextBar";
import { ReadinessPanel } from "@/components/Readiness";
import { AiStatusPanel } from "@/components/AiStatusPanel";
import { ScannerPanel } from "@/components/ScannerPanel";
import { ClearDatabasePanel } from "@/components/ClearDatabasePanel";

export default function SettingsPage() {
  return (
    <>
      <ContextBar
        title="Settings"
        meta={
          <span>
            Configuration is read from the project <span className="inline-code">.env</span> —
            restart the backend after editing it
          </span>
        }
      />

      <div className="view view--wide">
        <div className="grid gap-3.5 xl:grid-cols-2 xl:items-start">
          <div className="grid gap-3.5">
            <ReadinessPanel />
            <AiStatusPanel />
          </div>
          <div className="grid gap-3.5">
            <section className="card">
              <div className="card-head">
                <div>
                  <h2 className="card-title">GitLab access</h2>
                  <p className="card-sub">
                    Required for private repositories on {GITLAB_HOST}. The token needs the
                    <span className="inline-code"> read_repository</span> scope and is never written
                    to the database or logs.
                  </p>
                </div>
              </div>
              <pre className="code-block">SCA_GITLAB_TOKEN=glpat-your-token-here</pre>
              <a
                href={`https://${GITLAB_HOST}/-/user_settings/personal_access_tokens`}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn--sm mt-3"
              >
                Create a token ↗
              </a>
            </section>
            <ScannerPanel />
            <ClearDatabasePanel />
          </div>
        </div>
      </div>
    </>
  );
}
