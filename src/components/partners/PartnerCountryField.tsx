"use client";

import { useId, useMemo, useState } from "react";
import { listPartnerLocations, partnerLocationName } from "@/lib/partner/partner-locations";

const PARTNER_LOCATION_NOTICE =
  "Participation is subject to eligibility and payout availability in your country, confirmed before your earning account is activated.";

type PartnerCountryFieldProps = {
  name?: string;
  label?: string;
  hint?: string;
  defaultValue?: string;
  required?: boolean;
};

export function PartnerCountryField({
  name = "countryCode",
  label = "Country or territory",
  hint = `${PARTNER_LOCATION_NOTICE} You don’t need to live near Ivara Hous to participate.`,
  defaultValue = "",
  required = true,
}: PartnerCountryFieldProps) {
  const id = useId();
  const listId = `${id}-locations`;
  const locations = useMemo(() => listPartnerLocations(), []);
  const initial = defaultValue.trim().toUpperCase();
  const [selected, setSelected] = useState(initial);
  const [query, setQuery] = useState(partnerLocationName(initial) ?? "");
  const [open, setOpen] = useState(false);

  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return locations.slice(0, 12);
    return locations.filter((location) => location.name.toLowerCase().includes(needle)).slice(0, 12);
  }, [locations, query]);

  function choose(code: string, locationName: string) {
    setSelected(code);
    setQuery(locationName);
    setOpen(false);
  }

  return (
    <div className="space-y-2">
      <label htmlFor={id} className="block font-sans text-sm font-medium text-black">
        {label}
        {required ? (
          <span className="text-gray-mid">
            {" "}
            <span aria-hidden>*</span>
            <span className="sr-only">(required)</span>
          </span>
        ) : null}
      </label>
      <p id={`${id}-hint`} className="font-sans text-xs leading-relaxed text-gray-mid">
        {hint}
      </p>
      <input type="hidden" name={name} value={selected} />
      <input
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-describedby={`${id}-hint`}
        required={required}
        autoComplete="country-name"
        value={query}
        placeholder="Search countries and territories"
        className="luxury-input"
        onFocus={() => setOpen(true)}
        onChange={(event) => {
          setQuery(event.target.value);
          setSelected("");
          setOpen(true);
        }}
        onBlur={() => {
          window.setTimeout(() => {
            setOpen(false);
            const exact = locations.find(
              (location) => location.name.toLowerCase() === query.trim().toLowerCase()
            );
            if (exact) choose(exact.code, exact.name);
          }, 120);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && matches[0]) {
            event.preventDefault();
            choose(matches[0].code, matches[0].name);
          }
        }}
      />
      {open && matches.length > 0 ? (
        <ul id={listId} role="listbox" className="max-h-60 overflow-y-auto border border-black/15 bg-white">
          {matches.map((location) => (
            <li key={location.code} role="presentation">
              <button
                type="button"
                role="option"
                aria-selected={selected === location.code}
                className="block w-full px-4 py-3 text-left font-sans text-sm text-black hover:bg-gray-light"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(location.code, location.name)}
              >
                {location.name}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
