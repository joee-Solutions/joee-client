"use client";
import { sideNavigation, withPathTenant } from "@/utils/navigation";
import Image from "next/image";
import Link from "next/link";
import React, { useEffect, useMemo, useState } from "react";
import Cookies from "js-cookie";
import { usePathname, useRouter } from "next/navigation";
import { clearLastSession } from "@/lib/auth-store";
import { cn } from "@/lib/utils";
import { X } from "lucide-react";
import { isTenantAdmin, getRolesFromUser } from "@/utils/permissions";
import type { NavItem } from "@/utils/navigation";

interface SideNavigationProps {
  onClose?: () => void;
}

function filterNavByRole(items: NavItem[], roles: string[]): NavItem[] {
  if (isTenantAdmin(roles)) return items;
  return items.filter((item) => item.tenantUserAllowed === true);
}

const SideNavigation = ({ onClose }: SideNavigationProps) => {
  const router = useRouter();
  const pathName = usePathname();
  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  const userJson = typeof window !== "undefined" ? Cookies.get("user") : null;
  const user = useMemo(() => {
    try {
      return userJson ? JSON.parse(userJson) : null;
    } catch {
      return null;
    }
  }, [userJson]);
  const roles = getRolesFromUser(user);
  const visibleNav = useMemo(() => {
    // Avoid hydration mismatch: server can't access js-cookie values.
    // Render nav only after mount so SSR and first client render match.
    if (!isMounted) return [];
    return filterNavByRole(sideNavigation, roles);
  }, [isMounted, roles]);

  const handleLogout = async () => {
    try {
      Cookies.remove("auth_token");
      Cookies.remove("user");
      Cookies.remove("auth_user_id");
      Cookies.remove("refresh_token");
      Cookies.remove("otp_verified");
      await clearLastSession();
      router.push("/login");
    } catch (error) {
      console.log("Logout error:", error);
    }
  };
  const isPathNameMatch = (path: string) => {
    return pathName === path || pathName.endsWith(path);
  };

  const handleLinkClick = () => {
    // Close mobile menu when a link is clicked
    if (onClose) {
      onClose();
    }
  };

  return (
    <div className="w-72 bg-[#003465] overflow-y-scroll z-[100] min-h-screen lg:fixed lg:inset-y-0 relative">
      {/* Mobile Close Button */}
      <button
        onClick={onClose}
        className="lg:hidden absolute top-4 right-4 text-white hover:bg-white/10 p-2 rounded-full transition-colors z-10"
        aria-label="Close menu"
      >
        <X size={24} />
      </button>

      <div className="text-white py-12 flex flex-col items-center justify-center gap-2 border-b border-white mb-[59px]">
        <Image
          width={200}
          height={200}
          src="/assets/logo/logo.png"
          alt="LociCare Logo"
          className="w-16 h-16"
          priority
        />
        <p>LociCare by JOEE Solutions</p>
      </div>
      {visibleNav.map((item) => {
        const NavIcon = item.icon as React.ComponentType<{
          size?: number;
          className?: string;
        }> | null;
        const itemHref = item.href ? withPathTenant(pathName, item.href) : "";
        return (
        <div key={item.name} className="w-full">
          <div className={cn("flex flex-col items-start gap-4 w-full")}>
            {item.href && (
              <div
                className={cn(
                  "w-full",
                  isPathNameMatch(itemHref) ? "pl-8" : "pl-16"
                )}
              >
                <Link
                  className={cn(
                    "text-white flex gap-3 uppercase w-full py-4 items-center",
                    isPathNameMatch(itemHref)
                      ? "text-black bg-white rounded-l-full pl-8"
                      : ""
                  )}
                  href={itemHref}
                  onClick={handleLinkClick}
                >
                  {NavIcon ? (
                    <NavIcon
                      size={20}
                      className={cn(
                        "text-inherit",
                        isPathNameMatch(itemHref)
                          ? "fill-[#0085FF] text-[#0085FF]"
                          : ""
                      )}
                    />
                  ) : null}
                  {item.name}
                  {isPathNameMatch(itemHref) && (
                    <span className="bg-black h-1.5 w-1.5 rounded-full"></span>
                  )}
                </Link>
              </div>
            )}
          </div>
        </div>
        );
      })}
    </div>
  );
};

export default SideNavigation;
