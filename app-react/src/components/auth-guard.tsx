"use client";

import { useAuth } from "@/hooks/useAuth";
import { useRouter, usePathname } from "next/navigation";
import { useEffect } from "react";

export function AuthGuard({ children }: { children: React.ReactNode }) {
  const { user, profile, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  // Public routes that don't require authentication
  const publicRoutes = ["/", "/join/organization", "/join/collaborator"];
  const isPublicRoute = publicRoutes.includes(pathname);

  useEffect(() => {
    if (!loading && !user && !isPublicRoute) {
      // Redirect to landing page if not authenticated and trying to access a private route
      router.push("/");
    }
  }, [user, loading, router, isPublicRoute]);

  if (loading) {
    return (
      <div className="h-full w-full flex items-center justify-center bg-background">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
      </div>
    );
  }

  // If it's a public route, always render children
  if (isPublicRoute) {
    return <>{children}</>;
  }

  // For private routes, require user
  if (!user) {
    return (
      <div className="h-full w-full flex items-center justify-center bg-background p-4">
        <div className="max-w-md w-full p-8 bg-card rounded-2xl border shadow-xl text-center">
          <h1 className="text-2xl font-heading font-bold mb-4">Acesso Restrito</h1>
          <p className="text-muted-foreground mb-6">Você precisa estar autenticado para acessar o sistema.</p>
          <div className="flex flex-col gap-3">
            <a href="/" className="px-6 py-2 bg-primary text-primary-foreground rounded-lg font-medium">
              Ir para Início
            </a>
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
