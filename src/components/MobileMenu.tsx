"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Menu, X } from "lucide-react";
import { CATEGORIES } from "@/data/catalog";
import { useI18n } from "@/i18n/client";
import { LanguageToggle } from "./LanguageToggle";
import { getMainNav, useSection } from "./MainNav";

interface NavLink {
  label: string;
  href: string;
  current?: boolean;
  placeholder?: boolean;
}

export function MobileMenu({ utility }: { utility: NavLink[] }) {
  const [open, setOpen] = useState(false);
  const section = useSection();
  const { t,buyEnabled } = useI18n();

  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="grid h-10 w-10 place-items-center rounded-xl border border-line text-ink"
        aria-label={t.nav.openMenu}
        aria-expanded={open}
      >
        <Menu className="h-5 w-5" />
      </button>
      {open &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex flex-col bg-white"
            role="dialog"
            aria-modal="true"
            aria-label={t.nav.menu}
          >
            <div className="flex h-16 items-center justify-between border-b border-line px-4">
              <span className="eyebrow">{t.nav.menu}</span>
              <LanguageToggle className="ml-auto mr-3" />
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="grid h-10 w-10 place-items-center rounded-xl border border-line"
                aria-label={t.nav.closeMenu}
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav
              className="flex-1 overflow-y-auto px-4 py-6"
              onClick={(e) =>
                (e.target as HTMLElement).closest("a") && setOpen(false)
              }
            >
              <div className="grid grid-cols-2 gap-2">
                {getMainNav(buyEnabled).map((nav) => {
                  const l = { ...nav, label: t.nav[nav.id] };
                  const current = l.id === section;
                  const cls = "flex flex-col items-center rounded-xl border py-3 text-center text-sm font-bold uppercase tracking-[0.08em]";
                  return l.href ? (
                    <Link
                      key={l.id}
                      href={l.href}
                      aria-current={current ? "page" : undefined}
                      className={`${cls} ${current ? "border-brand bg-brand-soft text-brand" : "border-line text-ink"}`}
                    >
                      {l.label}
                    </Link>
                  ) : (
                    <span key={l.id} aria-disabled="true" className={`${cls} cursor-default border-line text-muted/70`}>
                      {l.label}
                      <span className="mt-0.5 text-[10px] font-semibold normal-case tracking-normal text-muted">{t.nav.comingSoon}</span>
                    </span>
                  );
                })}
              </div>
              <p className="eyebrow mt-8">{t.nav.sellADevice}</p>
              <ul className="mt-3 divide-y divide-line rounded-2xl border border-line">
                {CATEGORIES.map((c) => (
                  <li key={c.id}>
                    <Link
                      href={`/sell/${c.id}`}
                      className="flex min-h-12 items-center justify-between px-4 font-semibold"
                    >
                      {c.name}{" "}
                      <span aria-hidden className="text-muted">
                        →
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
              <ul className="mt-8 space-y-1">
                {utility.map((l) => (
                  <li key={l.label}>
                    <Link
                      href={l.href}
                      className="flex min-h-11 items-center text-ink-2"
                    >
                      {l.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          </div>,
          document.body,
        )}
    </>
  );
}
