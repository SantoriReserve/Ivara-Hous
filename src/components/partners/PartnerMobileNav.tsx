"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { PARTNER_NAV, isPartnerNavActive } from "@/lib/partner/partner-nav";

export function PartnerMobileNav() {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) {
      if (wasOpen.current) {
        menuButtonRef.current?.focus();
        wasOpen.current = false;
      }
      return;
    }

    wasOpen.current = true;
    closeButtonRef.current?.focus();

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("keydown", onKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div className="lg:hidden">
      <div className="sticky top-0 z-40 -mx-6 border-b border-black/10 bg-white px-6 py-4 sm:-mx-10 sm:px-10">
        <button
          ref={menuButtonRef}
          type="button"
          onClick={() => setOpen(true)}
          className="flex w-full items-center justify-between border border-black bg-black px-5 py-3.5 font-sans text-xs uppercase tracking-nav text-white transition-opacity hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
          aria-expanded={open}
          aria-controls="partner-mobile-drawer"
        >
          <span>Partner Menu</span>
          <span className="text-white/70" aria-hidden>
            ☰
          </span>
        </button>
      </div>

      {open && (
        <button
          type="button"
          tabIndex={-1}
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px]"
          aria-label="Close partner menu"
          onClick={() => setOpen(false)}
        />
      )}

      <aside
        id="partner-mobile-drawer"
        aria-label="Partner menu"
        className={`fixed inset-y-0 left-0 z-[60] flex w-[min(100%,20rem)] flex-col border-r border-black/10 bg-white shadow-2xl transition-[transform,visibility] duration-luxury ease-luxury ${
          open ? "visible translate-x-0" : "invisible -translate-x-full"
        }`}
      >
        <div className="flex items-center justify-between border-b border-black/10 px-6 py-5">
          <p className="luxury-label !text-gray-mid">Navigation</p>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={() => setOpen(false)}
            className="font-sans text-xs uppercase tracking-nav text-gray-mid transition-colors hover:text-black focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
          >
            Close
          </button>
        </div>
        <nav className="flex-1 overflow-y-auto px-4 py-6" aria-label="Partner navigation">
          <ul className="space-y-1">
            {PARTNER_NAV.map((item) => {
              const isActive = isPartnerNavActive(pathname, item.href);

              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={isActive ? "page" : undefined}
                    className={`block border-l-2 py-3 pl-4 font-sans text-sm uppercase tracking-nav transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black ${
                      isActive
                        ? "border-black text-black"
                        : "border-transparent text-gray-mid hover:border-black/20 hover:text-black"
                    }`}
                  >
                    {item.label}
                    <span className="mt-0.5 block text-[11px] normal-case tracking-normal text-gray-mid">
                      {item.description}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </aside>
    </div>
  );
}
