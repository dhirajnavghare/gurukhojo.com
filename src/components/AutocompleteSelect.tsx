"use client";

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, X } from "lucide-react";

export interface AutocompleteOption {
  value: string;
  label: string;
  subtitle?: string;
}

interface AutocompleteSelectProps {
  id: string;
  value: string;
  onChange: (value: string, option?: AutocompleteOption) => void;
  options: AutocompleteOption[];
  placeholder?: string;
  emptyText?: string;
  disabled?: boolean;
  allowCustom?: boolean;
  clearable?: boolean;
  ariaLabel?: string;
  className?: string;
}

/**
 * Accessible ARIA combobox combining instant autocomplete filtering with a
 * full browseable dropdown. Uses `.gk-input` tokens for consistent height,
 * border, dark-mode contrast, and single focus ring across all forms.
 */
export function AutocompleteSelect({
  id,
  value,
  onChange,
  options,
  placeholder = "Select or type to search...",
  emptyText = "No matching options",
  disabled = false,
  allowCustom = false,
  clearable = true,
  ariaLabel,
  className = "",
}: AutocompleteSelectProps) {
  const listboxId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const blurTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) ?? null,
    [options, value]
  );

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [typing, setTyping] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const displayText = typing
    ? query
    : allowCustom
    ? value
    : selectedOption?.label ?? "";

  const filteredOptions = useMemo(() => {
    const q = (typing ? query : "").trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        (opt.subtitle && opt.subtitle.toLowerCase().includes(q))
    );
  }, [options, query, typing]);

  useEffect(() => {
    if (!open || activeIndex < 0) return;
    const activeEl = document.getElementById(`${listboxId}-opt-${activeIndex}`);
    activeEl?.scrollIntoView({ block: "nearest" });
  }, [open, activeIndex, listboxId]);

  useEffect(() => {
    return () => {
      if (blurTimerRef.current) clearTimeout(blurTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setTyping(false);
        setQuery("");
        setActiveIndex(-1);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [open]);

  const commitOption = (opt: AutocompleteOption) => {
    onChange(opt.value, opt);
    setOpen(false);
    setTyping(false);
    setQuery("");
    setActiveIndex(-1);
  };

  const handleClear = () => {
    onChange("");
    setQuery("");
    setTyping(false);
    setActiveIndex(-1);
    if (!disabled) {
      inputRef.current?.focus();
      setOpen(true);
    }
  };

  const toggleDropdown = () => {
    if (disabled) return;
    if (open) {
      setOpen(false);
      setTyping(false);
      setQuery("");
      setActiveIndex(-1);
    } else {
      inputRef.current?.focus();
      setTyping(false);
      setQuery("");
      setOpen(true);
      setActiveIndex(-1);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (disabled) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        setActiveIndex(filteredOptions.length > 0 ? 0 : -1);
      } else {
        setActiveIndex((prev) =>
          filteredOptions.length === 0 ? -1 : (prev + 1) % filteredOptions.length
        );
      }
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        setActiveIndex(filteredOptions.length > 0 ? filteredOptions.length - 1 : -1);
      } else {
        setActiveIndex((prev) =>
          filteredOptions.length === 0
            ? -1
            : prev <= 0
            ? filteredOptions.length - 1
            : prev - 1
        );
      }
      return;
    }
    if (e.key === "Enter") {
      if (open && activeIndex >= 0 && filteredOptions[activeIndex]) {
        e.preventDefault();
        commitOption(filteredOptions[activeIndex]);
      } else if (open) {
        setOpen(false);
        setTyping(false);
        setQuery("");
        setActiveIndex(-1);
      }
      return;
    }
    if (e.key === "Escape" && open) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      setTyping(false);
      setQuery("");
      setActiveIndex(-1);
    }
  };

  const hasValue = Boolean(allowCustom ? value : selectedOption || (typing && query));

  return (
    <div ref={containerRef} className={`relative min-w-0 ${className}`}>
      <input
        ref={inputRef}
        id={id}
        type="text"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-controls={listboxId}
        aria-autocomplete="list"
        aria-activedescendant={
          open && activeIndex >= 0 ? `${listboxId}-opt-${activeIndex}` : undefined
        }
        autoComplete="off"
        disabled={disabled}
        value={displayText}
        placeholder={placeholder}
        className={`gk-input ${clearable && hasValue && !disabled ? "pr-14" : "pr-9"} text-ellipsis`}
        onFocus={() => {
          if (disabled) return;
          setOpen(true);
          if (!allowCustom) {
            setTyping(false);
            setQuery("");
          }
        }}
        onChange={(e) => {
          const next = e.target.value;
          if (allowCustom) {
            setTyping(true);
            setQuery(next);
            onChange(next);
          } else {
            setTyping(true);
            setQuery(next);
            if (!next) onChange("");
          }
          setOpen(true);
          setActiveIndex(allowCustom ? -1 : 0);
        }}
        onBlur={() => {
          // Small fallback when focus moves via Tab instead of mousedown
          if (blurTimerRef.current) clearTimeout(blurTimerRef.current);
          blurTimerRef.current = setTimeout(() => {
            if (
              containerRef.current &&
              !containerRef.current.contains(document.activeElement)
            ) {
              setOpen(false);
              setTyping(false);
              setQuery("");
              setActiveIndex(-1);
            }
          }, 0);
        }}
        onKeyDown={handleKeyDown}
      />

      <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
        {clearable && hasValue && !disabled && (
          <button
            type="button"
            aria-label={`Clear ${ariaLabel || "selection"}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={handleClear}
            className="w-6 h-6 rounded-md inline-flex items-center justify-center text-[var(--muted)] hover:text-[var(--dark)] hover:bg-[var(--surface2)] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
        <button
          type="button"
          disabled={disabled}
          aria-label={`Toggle ${ariaLabel || "options"}`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={toggleDropdown}
          className="w-6 h-6 rounded-md inline-flex items-center justify-center text-[var(--mid)] hover:text-[var(--dark)] disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
        >
          <ChevronDown
            className={`w-4 h-4 transition-transform duration-150 ${open ? "rotate-180" : ""}`}
          />
        </button>
      </div>

      {open && !disabled && (
        <ul
          id={listboxId}
          role="listbox"
          aria-label={ariaLabel || placeholder}
          className="absolute left-0 right-0 mt-1.5 z-40 max-h-60 overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--white)] py-1 shadow-lg"
        >
          {filteredOptions.length === 0 ? (
            <li className="px-3 py-2 text-xs text-[var(--mid)]">
              {allowCustom && query.trim()
                ? `Search tutors for "${query.trim()}"`
                : emptyText}
            </li>
          ) : (
            filteredOptions.map((opt, idx) => {
              const isSelected = allowCustom
                ? opt.label.toLowerCase() === value.trim().toLowerCase()
                : opt.value === value;
              const isActive = idx === activeIndex;
              return (
                <li
                  key={`${opt.value}-${idx}`}
                  id={`${listboxId}-opt-${idx}`}
                  role="option"
                  aria-selected={isSelected}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    commitOption(opt);
                  }}
                  onMouseEnter={() => setActiveIndex(idx)}
                  className={`flex items-center justify-between gap-2 px-3 py-2 text-sm cursor-pointer transition-colors ${
                    isActive
                      ? "bg-[var(--brand-pale)] text-[var(--dark)]"
                      : isSelected
                      ? "bg-[var(--brand-light)]/60 text-[var(--brand)] font-semibold"
                      : "text-[var(--dark)] hover:bg-[var(--surface)]"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium">{opt.label}</div>
                    {opt.subtitle && (
                      <div className="truncate text-xs text-[var(--mid)]">{opt.subtitle}</div>
                    )}
                  </div>
                  {isSelected && <Check className="w-4 h-4 text-[var(--brand)] shrink-0" />}
                </li>
              );
            })
          )}
        </ul>
      )}
    </div>
  );
}
