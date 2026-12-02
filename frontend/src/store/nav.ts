import { create } from "zustand";

const KEY = "offerlab-last-profile";

export const useNavStore = create<{ last: string; setLast: (id: string) => void }>((set) => ({
  last: localStorage.getItem(KEY) || "",
  setLast: (id) => {
    localStorage.setItem(KEY, id);
    set({ last: id });
  },
}));