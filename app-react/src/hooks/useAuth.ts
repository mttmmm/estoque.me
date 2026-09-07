"use client";

import { useState, useEffect } from "react";
import { onAuthStateChanged, User } from "firebase/auth";
import { doc, getDoc, collection, query, where, getDocs } from "firebase/firestore";
import { auth, db } from "@/lib/firebase";

export interface UserProfile {
  uid: string;
  email: string;
  role: string;
  permissions: string[];
  displayName?: string;
}

interface AuthState {
  user: User | null;
  profile: UserProfile | null;
  loading: boolean;
}

export function useAuth() {
  const [state, setState] = useState<AuthState>({
    user: null,
    profile: null,
    loading: true,
  });

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (user) {
        try {
          // 1. Attempt to get profile from 'usuarios' collection
          const userDoc = await getDoc(doc(db, "usuarios", user.uid));
          let role = "admin";
          let permissions: string[] = [];

          if (userDoc.exists()) {
            const data = userDoc.data();
            role = data.role || "admin";
            permissions = data.permissions || [];
          } else {
            // 2. Fallback: check 'organization_members'
            const orgSnap = await getDocs(
              query(collection(db, "organization_members"), where("email", "==", user.email))
            );
            if (!orgSnap.empty) {
              const memberData = orgSnap.docs[0].data();
              role = memberData.role || "colaborador";
              permissions = memberData.permissions || ["inventory", "events"];
            } else {
              role = "admin";
            }
          }

          setState({
            user,
            profile: {
              uid: user.uid,
              email: user.email || "",
              role,
              permissions,
              displayName: user.displayName || user.email?.split("@")[0],
            },
            loading: false,
          });
        } catch (error) {
          console.error("Error loading user profile:", error);
          setState({ user, profile: null, loading: false });
        }
      } else {
        setState({ user: null, profile: null, loading: false });
      }
    });

    return () => unsubscribe();
  }, []);

  const hasPermission = (perm: string) => {
    if (!state.profile) return false;
    if (state.profile.role === "admin") return true;
    return state.profile.permissions.includes(perm);
  };

  return { ...state, hasPermission };
}
