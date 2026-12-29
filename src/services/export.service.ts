// Export: the local server renders the project file on disk.
// startExport saves nothing itself, so callers flush autosave first.
import { getProjectPath } from "@/local/project-api";

type Status = "queued" | "processing" | "completed" | "failed" | "not_found";
export type ExportStatus = { status: Status; progress?: number; downloadUrl?: string; error?: string };

const exportService = {
  async startExport(params: { projectId?: number; format: string }): Promise<string> {
    const res = await fetch("/api/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ project: getProjectPath(), format: params.format }),
    });
    if (!res.ok) throw new Error(await res.text());
    return (await res.json()).id;
  },
  // The export already queued or running for the open file, so a reloaded tab can follow it.
  async findRunningExport(): Promise<string | null> {
    const res = await fetch(`/api/export?path=${encodeURIComponent(getProjectPath() ?? "")}`);
    return res.ok ? (await res.json()).id : null;
  },
  async getExportStatus(exportId: string): Promise<ExportStatus> {
    const res = await fetch(`/api/export/${encodeURIComponent(exportId)}`);
    if (res.status === 404) return { status: "not_found" };
    return res.json();
  },
};

export default exportService;
