import { create } from "zustand";
import { api, ApiError } from "../lib/api";
import type { FieldError, Resume, ResumeVersion } from "../lib/types";

interface ResumeState {
  profileId: string;
  draft: Resume | null;
  savedJson: string;
  version: number;
  versions: ResumeVersion[];
  dirty: boolean;
  saving: boolean;
  fieldErrors: FieldError[];
  load: (profileId: string) => Promise<void>;
  setDraft: (fn: (r: Resume) => Resume) => void;
  save: () => Promise<void>;
  importText: (text: string) => Promise<boolean>;
  importResume: (resume: Resume) => Promise<boolean>;
  rollback: (versionId: string) => Promise<void>;
  loadVersions: () => Promise<void>;
  fetchVersionResume: (versionId: string) => Promise<Resume>;
  clearErrors: () => void;
}

export const useResumeStore = create<ResumeState>((set, get) => ({
  profileId: "",
  draft: null,
  savedJson: "",
  version: 0,
  versions: [],
  dirty: false,
  saving: false,
  fieldErrors: [],

  load: async (profileId) => {
    set({ profileId, draft: null, savedJson: "", version: 0, versions: [], dirty: false, fieldErrors: [] });
    const resume = await api.get<Resume>(`/profiles/${profileId}/resume`);
    const versions = await api.get<ResumeVersion[]>(`/profiles/${profileId}/resume/versions`);
    set({
      profileId,
      draft: resume,
      savedJson: JSON.stringify(resume),
      version: versions[0]?.version ?? 1,
      versions,
      dirty: false,
      fieldErrors: [],
    });
  },

  setDraft: (fn) => {
    const cur = get().draft;
    if (!cur) return;
    const next = fn(cur);
    set({ draft: next, dirty: JSON.stringify(next) !== get().savedJson });
  },

  save: async () => {
    const { draft, profileId } = get();
    if (!draft) return;
    set({ saving: true, fieldErrors: [] });
    try {
      const res = await api.put<{ version: number; resume: Resume }>(`/profiles/${profileId}/resume`, draft);
      set({
        draft: res.resume,
        savedJson: JSON.stringify(res.resume),
        version: res.version,
        dirty: false,
      });
      await get().loadVersions();
    } catch (e) {
      if (e instanceof ApiError && Array.isArray(e.detail)) {
        const mapped = (e.detail as FieldError[]).map((err) => ({
          ...err,
          msg: err.msg.replace(/String should have at least (\d+) character/i, "内容不能为空（至少 $1 个字符）"),
        }));
        set({ fieldErrors: mapped });
      }
      throw e;
    } finally {
      set({ saving: false });
    }
  },

  importText: async (text) => {
    const { profileId } = get();
    set({ fieldErrors: [] });
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      set({ fieldErrors: [{ loc: ["json"], msg: "不是合法的 JSON 文本" }] });
      return false;
    }
    const looksLikeResume =
      !!parsed && typeof parsed === "object" && !Array.isArray(parsed) &&
      typeof (parsed as Record<string, unknown>).basics === "object" && (parsed as Record<string, unknown>).basics !== null;
    if (!looksLikeResume) {
      set({ fieldErrors: [{ loc: ["json"], msg: "不是 OfferLab 简历 JSON：缺少 basics 字段。其他简历工具导出的格式无法直接导入，请使用本工具「导出」得到的文件" }] });
      return false;
    }
    try {
      const res = await api.post<{ version: number; resume: Resume }>(`/profiles/${profileId}/resume/import`, parsed);
      set({
        draft: res.resume,
        savedJson: JSON.stringify(res.resume),
        version: res.version,
        dirty: false,
      });
      await get().loadVersions();
      return true;
    } catch (e) {
      if (e instanceof ApiError && Array.isArray(e.detail)) set({ fieldErrors: e.detail as FieldError[] });
      else set({ fieldErrors: [{ loc: ["json"], msg: String(e) }] });
      return false;
    }
  },

  importResume: async (resume) => {
    const { profileId } = get();
    set({ fieldErrors: [] });
    try {
      const res = await api.post<{ version: number; resume: Resume }>(`/profiles/${profileId}/resume/import`, resume);
      set({
        draft: res.resume,
        savedJson: JSON.stringify(res.resume),
        version: res.version,
        dirty: false,
      });
      await get().loadVersions();
      return true;
    } catch (e) {
      if (e instanceof ApiError && Array.isArray(e.detail)) set({ fieldErrors: e.detail as FieldError[] });
      else set({ fieldErrors: [{ loc: ["resume"], msg: (e as Error).message || String(e) }] });
      return false;
    }
  },

  rollback: async (versionId) => {
    const { profileId } = get();
    const res = await api.post<{ version: number; resume: Resume }>(`/profiles/${profileId}/resume/rollback`, {
      version_id: versionId,
    });
    set({ draft: res.resume, savedJson: JSON.stringify(res.resume), version: res.version, dirty: false });
    await get().loadVersions();
  },

  loadVersions: async () => {
    const versions = await api.get<ResumeVersion[]>(`/profiles/${get().profileId}/resume/versions`);
    set({ versions });
  },

  fetchVersionResume: async (versionId) => {
    const res = await api.get<{ resume: Resume }>(`/profiles/${get().profileId}/resume/versions/${versionId}`);
    return res.resume;
  },

  clearErrors: () => set({ fieldErrors: [] }),
}));

export function downloadResume(resume: Resume, filename: string) {
  const blob = new Blob([JSON.stringify(resume, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}