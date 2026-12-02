import { create } from "zustand";
import { api } from "../lib/api";

export interface Profile {
  id: string;
  name: string;
  target_role: string;
  created_at: string;
}

interface ProfileState {
  profiles: Profile[];
  loading: boolean;
  fetchProfiles: () => Promise<void>;
  createProfile: (name: string, targetRole: string) => Promise<Profile>;
  deleteProfile: (id: string) => Promise<void>;
}

export const useProfileStore = create<ProfileState>((set, get) => ({
  profiles: [],
  loading: false,
  fetchProfiles: async () => {
    set({ loading: true });
    try {
      set({ profiles: await api.get<Profile[]>("/profiles") });
    } finally {
      set({ loading: false });
    }
  },
  createProfile: async (name, targetRole) => {
    const p = await api.post<Profile>("/profiles", { name, target_role: targetRole });
    await get().fetchProfiles();
    return p;
  },
  deleteProfile: async (id) => {
    await api.del(`/profiles/${id}`);
    await get().fetchProfiles();
  },
}));