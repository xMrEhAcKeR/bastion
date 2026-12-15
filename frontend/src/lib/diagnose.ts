export type Diagnosis = {
  title: string;
  body: string;
  fix?: string;
  action?: { href: string; label: string };
};

/**
 * Turn raw git/backend stderr into something a reviewer can act on. Raw stderr is
 * never the headline anywhere in the product — it stays available underneath, but
 * what the user reads first is the diagnosis and the fix.
 */
export function diagnose(error: string): Diagnosis {
  const text = error.toLowerCase();

  if (
    text.includes("authentication required") ||
    text.includes("authentication failed") ||
    text.includes("could not read username") ||
    text.includes("terminal prompts disabled")
  ) {
    return {
      title: "GitLab authentication required",
      body: "The repository is private, or the configured token cannot read it. Add a token with the read_repository scope and restart the backend.",
      fix: "SCA_GITLAB_TOKEN=glpat-your-token-here",
      action: { href: "/settings", label: "Token settings" },
    };
  }

  if (
    text.includes("could not read") ||
    text.includes("repository not found") ||
    text.includes("not found")
  ) {
    return {
      title: "Repository could not be read",
      body: "The URL may be wrong, the branch may not exist, or the token has no access to this project.",
      action: { href: "/", label: "Start a new review" },
    };
  }

  if (text.includes("ollama") || text.includes("ai review") || text.includes("model")) {
    return {
      title: "Local AI review failed",
      body: "The scanners may have finished, but the AI pass could not complete. Check that Ollama is running and the configured model responds.",
      fix: "ollama serve",
      action: { href: "/settings", label: "Check AI status" },
    };
  }

  if (text.includes("interrupted")) {
    return {
      title: "Interrupted by a backend restart",
      body: "The scan was in flight when the server reloaded. Results from that run were discarded — run the review again.",
      action: { href: "/", label: "Run it again" },
    };
  }

  if (text.includes("timeout") || text.includes("timed out")) {
    return {
      title: "The scan timed out",
      body: "A scanner ran past its time budget. Large monorepos can exceed it — retry, or scan a narrower branch.",
      action: { href: "/", label: "Run it again" },
    };
  }

  return {
    title: "Scan failed",
    body: "The pipeline stopped before it finished. The raw error is below.",
  };
}
