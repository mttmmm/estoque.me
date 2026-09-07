"use client";

import Link from "next/link";
import { motion } from "framer-motion";

export default function LandingPage() {
  return (
    <div className="min-h-screen w-full flex flex-col items-center justify-center bg-[#2C1A0E] text-[#EEDCBB] p-6">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.8 }}
        className="max-w-2xl w-full text-center space-y-12"
      >
        {/* Logo / Header Section */}
        <div className="space-y-4">
          <h1 className="text-6xl md:text-8xl font-serif font-bold leading-tight tracking-tight">
            Estoque.<br />itine<br />rante
          </h1>
          <div className="flex items-center justify-center gap-6">
            <div className="h-[1px] flex-1 bg-[#EEDCBB]/30" />
            <p className="text-xs uppercase tracking-[0.3em] text-[#EEDCBB]/60 font-medium">
              Sistema de Estoque para Eventos
            </p>
            <div className="h-[1px] flex-1 bg-[#EEDCBB]/30" />
          </div>
        </div>

        {/* Action Buttons */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 max-w-xl mx-auto">
          <Link
            href="/join/collaborator"
            className="group relative p-8 bg-transparent border border-[#EEDCBB]/30 rounded-2xl hover:bg-[#EEDCBB]/10 transition-all duration-300 text-center"
          >
            <div className="space-y-3">
              <h3 className="text-xl font-serif font-semibold">Colaborador</h3>
              <p className="text-sm text-[#EEDCBB]/60">
                Entre para auxiliar em um evento ou organização.
              </p>
              <span className="inline-block mt-4 px-6 py-2 bg-[#EEDCBB] text-[#2C1A0E] rounded-full text-sm font-bold group-hover:scale-105 transition-transform">
                Entrar como Colaborador
              </span>
            </div>
          </Link>

          <Link
            href="/join/organization"
            className="group relative p-8 bg-transparent border border-[#EEDCBB]/30 rounded-2xl hover:bg-[#EEDCBB]/10 transition-all duration-300 text-center"
          >
            <div className="space-y-3">
              <h3 className="text-xl font-serif font-semibold">Organização</h3>
              <p className="text-sm text-[#EEDCBB]/60">
                Gerencie todo o seu inventário e logística.
              </p>
              <span className="inline-block mt-4 px-6 py-2 bg-[#EEDCBB] text-[#2C1A0E] rounded-full text-sm font-bold group-hover:scale-105 transition-transform">
                Entrar como Organização
              </span>
            </div>
          </Link>
        </div>

        {/* Footer */}
        <footer className="pt-12">
          <p className="text-xs text-[#EEDCBB]/40 italic">
            Acesso restrito a administradores e colaboradores autorizados.
          </p>
        </footer>
      </motion.div>
    </div>
  );
}
