"use client";

import * as React from "react";
import { motion, AnimatePresence } from "framer-motion";
import { ChevronLeft, LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import Link from "next/link";

export interface MotionSlideMenuItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  href?: string;
  children?: MotionSlideMenuItem[];
}

interface MotionSlideMenuProps {
  items: MotionSlideMenuItem[];
  defaultPath?: string[];
  onPathChange?: (path: string[]) => void;
  className?: string;
}

export function MotionSlideMenu({
  items,
  defaultPath = [],
  onPathChange,
  className,
}: MotionSlideMenuProps) {
  const [path, setPath] = React.useState<string[]>(defaultPath);
  const [isPressed, setIsPressed] = React.useState(false);

  // Find the current level of items based on the path
  const getCurrentLevel = () => {
    let current = items;
    for (const id of path) {
      const found = current.find((item) => item.id === id);
      if (found && found.children) {
        current = found.children;
      } else {
        break;
      }
    }
    return current;
  };

  const currentLevel = getCurrentLevel();
  const activeItem = items.flatMap(i => [i, ...flattenItems(i)]).find(i => i.id === path[path.length - 1]);
  const parentItem = path.length > 1 ? findItemById(items, path[path.length - 2]) : null;
  const rootItem = path.length > 0 ? findItemById(items, path[0]) : null;

  function flattenItems(item: MotionSlideMenuItem): MotionSlideMenuItem[] {
    let children = [];
    if (item.children) {
      item.children.forEach(child => {
        children.push(child, ...flattenItems(child));
      });
    }
    return children;
  }

  function findItemById(items: MotionSlideMenuItem[], id: string): MotionSlideMenuItem | undefined {
    for (const item of items) {
      if (item.id === id) return item;
      if (item.children) {
        const found = findItemById(item.children, id);
        if (found) return found;
      }
    }
    return undefined;
  }

  const handleNavigate = (item: MotionSlideMenuItem) => {
    if (item.children) {
      const newPath = [...path, item.id];
      setPath(newPath);
      onPathChange?.(newPath);
    } else if (item.href) {
      // Handle link navigation if needed, or let Link component handle it
    }
  };

  const handleBack = () => {
    const newPath = path.slice(0, -1);
    setPath(newPath);
    onPathChange?.(newPath);
  };

  return (
    <div className={cn("relative h-full w-full max-h-[600px] overflow-hidden rounded-2xl bg-background border shadow-xl", className)}>
      {/* Header */}
      <div className="flex items-center h-14 px-4 border-b bg-muted/30 shrink-0">
        <AnimatePresence mode="wait">
          {path.length > 0 ? (
            <motion.button
              key="back-btn"
              initial={{ opacity: 0, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -10 }}
              onClick={handleBack}
              className="p-2 hover:bg-accent rounded-full transition-colors"
            >
              <ChevronLeft className="w-5 h-5 text-foreground" />
            </motion.button>
          ) : (
            <div className="w-9" /> // Spacer
          )}
        </AnimatePresence>

        <div className="ml-2 font-semibold text-foreground overflow-hidden whitespace-nowrap">
          <AnimatePresence mode="wait">
            <motion.span
              key={path[path.length - 1] || "root"}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
            >
              {path.length === 0 ? "Menu" : (findItemById(items, path[path.length - 1])?.label || "Menu")}
            </motion.span>
          </AnimatePresence>
        </div>
      </div>

      {/* Items List */}
      <div className="overflow-y-auto h-full p-2 space-y-1">
        <AnimatePresence mode="popLayout">
          <motion.div
            key={path.join("/")}
            initial={{ x: 20, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: -20, opacity: 0 }}
            transition={{ type: "spring", bounce: 0.2, duration: 0.4 }}
            className="space-y-1"
          >
            {currentLevel.map((item) => (
              <MenuItem
                key={item.id}
                item={item}
                depth={path.length}
                isActive={path[path.length - 1] === item.id}
                onClick={() => handleNavigate(item)}
              />
            ))}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}

function MenuItem({ item, depth, isActive, onClick }: { item: MotionSlideMenuItem, depth: number, isActive: boolean, onClick: () => void }) {
  return (
    <motion.div
      layout
      className={cn(
        "group flex items-center justify-between p-3 rounded-xl cursor-pointer transition-all duration-75",
        "hover:bg-accent hover:text-accent-foreground",
        isActive ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:text-foreground",
        "pl-4"
      )}
      style={{ paddingLeft: `${(depth * 12) + 16}px` }}
      onClick={onClick}
    >
      <div className="flex items-center gap-3">
        {item.icon && (
          <motion.div
            className="w-5 h-5 flex items-center justify-center"
            whileHover={{ scale: 1.1 }}
          >
            {item.icon}
          </motion.div>
        )}
        <span className="text-sm font-medium">{item.label}</span>
      </div>

      {item.children && (
        <ChevronRight className={cn("w-4 h-4 transition-transform duration-200", isActive && "rotate-90")} />
      )}

      {item.href && !item.children && (
        <Link href={item.href} className="w-full h-full absolute inset-0">
          <span className="sr-only">{item.label}</span>
        </Link>
      )}
    </motion.div>
  );
}

function ChevronRight({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="24" height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="m9 18 6-6-6-6"/>
    </svg>
  );
}
