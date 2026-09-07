"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { useRouter } from "next/navigation";
import { ChevronLeft, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { db } from "@/lib/firebase";
import { collection, query, where, getDocs, addDoc, serverTimestamp, doc, updateDoc, setDoc } from "firebase/firestore";
import { auth } from "@/lib/firebase";
import { signInWithEmailAndPassword, createUserWithEmailAndPassword } from "firebase/auth";

export default function JoinOrganization() {
  const [licenseCode, setLicenseCode] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const router = useRouter();

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);

    if (licenseCode.length !== 20) {
      setError("O código de licença deve ter exatamente 20 dígitos.");
      setLoading(false);
      return;
    }

    try {
      // 1. Validate license code in Firestore
      const licensesRef = collection(db, "licenses");
      const q = query(licensesRef, where("code", "==", licenseCode), where("active", "==", true));
      const snap = await getDocs(q);

      if (snap.empty) {
        throw new Error("Código de licença inválido ou já utilizado.");
      }

      const licenseDoc = snap.docs[0];
      const licenseData = licenseDoc.data();

      // 2. Auth User
      let user;
      try {
        user = (await signInWithEmailAndPassword(auth, email, password)).user;
      } catch {
        // If user doesn't exist, create them
        user = (await createUserWithEmailAndPassword(auth, email, password)).user;
      }

      // 3. Create Organization
      const orgRef = await addDoc(collection(db, "organizations"), {
        name: `${email.split('@')[0]} Organization`,
        adminId: user.uid,
        createdAt: serverTimestamp(),
      });

      // 4. Update User Profile
      const userProfileRef = doc(db, "usuarios", user.uid);
      await setDoc(userProfileRef, {
        email,
        role: "admin",
        organizationId: orgRef.id,
        permissions: ["inventory_manage", "events_manage", "org_manage"],
        updatedAt: serverTimestamp(),
      }, { merge: true });

      // 5. Mark license as used
      await updateDoc(doc(db, "licenses", licenseDoc.id), {
        active: false,
        usedBy: orgRef.id,
        usedAt: serverTimestamp(),
      });

      router.push("/dashboard");
    } catch (err: any) {
      setError(err.message || "Erro ao processar a organização.");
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
              <ShieldCheck className="w-12 h-12 text-[#EEDCBB]" />
            </div>
          </div>
          <h1 className="text-3xl font-serif font-bold">Ativar Organização</h1>
          <p className="text-sm text-[#EEDCBB]/60">Insira seu código de licença de 20 dígitos para começar.</p>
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
              placeholder="exemplo@email.com"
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

          <div className="space-y-2">
            <label className="text-xs uppercase tracking-wider text-[#EEDCBB]/60 font-medium">Código de Licença (20 dígitos)</label>
            <input
              type="text"
              required
              maxLength={20}
              value={licenseCode}
              onChange={(e) => setLicenseCode(e.target.value)}
              className="w-full p-3 bg-white/5 border border-[#EEDCBB]/20 rounded-xl focus:border-[#EEDCBB] outline-none transition-colors font-mono tracking-widest"
              placeholder="XXXXXXXXXXXXXXXXXXXX"
            />
          </div>

          {error && <p className="text-sm text-red-400 text-center">{error}</p>}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-4 bg-[#EEDCBB] text-[#2C1A0E] rounded-xl font-bold hover:bg-[#DABF9A] transition-colors disabled:opacity-50"
          >
            {loading ? "Validando..." : "Ativar Sistema"}
          </button>
        </form>
      </motion.div>
    </div>
  );
}
