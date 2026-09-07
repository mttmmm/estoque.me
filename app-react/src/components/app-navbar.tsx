"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { MotionSlideMenu, type MotionSlideMenuItem } from "@/components/unlumen-ui/motion-slide-menu";
import {
  LayoutDashboard,
  User,
  Settings,
  FolderKanban,
  BookOpen,
  LifeBuoy,
  LogOut
} from "lucide-react";

const menuItems: MotionSlideMenuItem[] = [
  {
    id: "dashboard",
    label: "Dashboard",
    icon: <LayoutDashboard className="w-5 h-5" />,
    href: "/dashboard",
  },
  {
    id: "profile",
    label: "Profile",
    icon: <User className="w-5 h-5" />,
    href: "/profile",
  },
  {
    id: "settings",
    label: "Settings",
    icon: <Settings className="w-5 h-5" />,
    children: [
      { id: "usage", label: "Usage", href: "/settings/usage" },
      {
        id: "billing",
        label: "Billing",
        children: [
          {
            id: "manage-plan",
            label: "Manage plan",
            href: "/settings/billing",
          },
        ],
      },
    ],
  },
  {
    id: "projects",
    label: "Projects",
    icon: <FolderKanban className="w-5 h-5" />,
    href: "/projects",
  },
  {
    id: "docs",
    label: "Documentation",
    icon: <BookOpen className="w-5 h-5" />,
    href: "/docs",
  },
  {
    id: "support",
    label: "Support",
    icon: <LifeBuoy className="w-5 h-5" />,
    href: "/support",
  },
  {
    id: "logout",
    label: "Logout",
    icon: <LogOut className="w-5 h-5" />,
    href: "/logout",
  },
];

export function AppNavbar() {
  const pathname = usePathname();
  const publicRoutes = ["/", "/join/organization", "/join/collaborator"];

  if (publicRoutes.includes(pathname)) {
    return null;
  }

  return (
    <aside className="w-72 h-screen border-r bg-background p-4 flex flex-col">
      <div className="mb-8 px-2">
        <h1 className="text-2xl font-heading font-bold text-primary">
          Estoque<br />Itinerante
        </h1>
        <p className="text-xs text-muted-foreground mt-1">Logística de Eventos</p>
      </div>

      <div className="flex-1 overflow-hidden">
        <MotionSlideMenu items={menuItems} className="w-full h-full" />
      </div>
    </aside>
  );
}
