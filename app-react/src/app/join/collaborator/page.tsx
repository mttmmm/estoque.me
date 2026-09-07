"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { useRouter } from "next/navigation";
import { ChevronLeft, UserPlus } from "lucide-react";
import Link from "next/link";
import { db } from "@/lib/firebase";
import { collection, query, where, getDocs, deleteDoc, doc, setDoc, serverTimestamp } from "firebase/firestore";
import { auth } from "@/lib/firebase";
import { signInWithEmailAndPassword, createUserWithEmailAndPassword } from "firebase/auth";
import { doc, setDoc } from "firebase/firestore";

export default function JoinCollaborator() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const router = useRouter();

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      // 1. Check if this email has been invited by any organization
      // Looking for a 'collaborators' subcollection or a global invited list
      // Let's assume the organization adds emails to a 'pending_invites' collection
      const invitesRef = collection(db, "pending_invites");
      const q = query(invitesRef, where("email", "==", email.toLowerCase().trim()));
      const snap = await getDocs(q);

      if (snap.empty) {
        throw new Error("Seu e-mail não foi autorizado por nenhuma organização.");
      }

      const inviteDoc = snap.docs[0];
      const inviteData = inviteDoc.data();
      const organizationId = inviteData.organizationId;
      const assignedRole = inviteData.role || "colaborador";

      // 2. Auth User
      let user;
      try {
        user = (await signInWithEmailAndPassword(auth, email, password)).user;
      } catch {
        user = (await createUserWithEmailAndPassword(auth, email, password)).user;
      }

      // 3. Link user to the organization
      const userProfileRef = doc(db, "usuarios", user.uid);
      await setDoc(userProfileRef, {
        email: email.toLowerCase().trim(),
        role: assignedRole,
        organizationId: organizationId,
        permissions: assignedRole === "admin" ? ["inventory_manage", "events_manage", "org_manage"] : ["inventory", "events"],
        updatedAt: serverTimestamp(),
      }, { merge: true });

      // 4. Clean up invite
      await deleteDoc(doc(db, "pending_invites", inviteDoc.id));

      router.push("/dashboard");
    } catch (err: any) {
      setError(err.message || "Erro ao processar a entrada de colaborador.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full flex flex-col items-center justify-center bg-[#2C1A0E] text-[#EEDCBB] p-6">
      <Link href="/" className="absolute top-8 left-8 flex items-center gap-2 text-sm opacity-60 hover:opacity-100 transition-opacity">
        <ChevronLeft className="w-4 h-4" /> Voltar
      </Link>

      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        className="max-w-md w-full space-y-8"
      >
        <div className="text-center space-y-2">
          <div className="flex justify-center mb-4">
            <div className="p-4 bg-[#EEDCBB]/10 rounded-full">
              <UserPlus className="w-12 h-12 text-[#EEDCBB]" />
            </div>
          </div>
          <h1 className="text-3xl font-serif font-bold">Acesso Colaborador</h1>
          <p className="text-sm text-[#EEDCBB]/60">Insira seus dados para se integrar à sua organização.</p>
        </div>

        <form onSubmit={handleJoin} className="space-y-4">
          <div className="space-y-2">
            <label className="text-xs uppercase tracking-wider text-[#EEDCBB]/60 font-medium">E-mail</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full p-3 bg-white/5 border border-[#EEDCBB]/20 rounded-xl focus:border-[#EEDCBB] outline-none transition-colors"
              placeholder="seu-email@exemplo.com"
            />
          </div>

          <div className="space-y-2">
            <label className="text-xs uppercase tracking-wider text-[#EEDCBB]/60 font-medium">Senha</label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full p-3 bg-white/5 border border-[#EEDCBB]/20 rounded-xl focus:border-[#EEDCBB] outline-none transition-colors"
              placeholder="••••••••"
            />
          </div>

          {error && <p className="text-sm text-red-400 text-center">{error}</p>}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-4 bg-[#EEDCBB] text-[#2C1A0E] rounded-xl font-bold hover:bg-[#DABF9A] transition-colors disabled:opacity-50"
          >
            {loading ? "Verificando convite..." : "Entrar como Colaborador"}
          </button>
        </form>
      </motion.div>
    </div>
  );
}
