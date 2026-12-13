"use client";

import React, { useState, useRef, useEffect, useLayoutEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { LuChevronDown, LuSearch, LuCheck } from 'react-icons/lu';
import { cn } from '@/shared/utils/cn';

export interface Option {
  value: string;
  label: string;
}

interface SearchableSelectProps {
  options: Option[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  triggerClassName?: string;
  disabled?: boolean;
  searchable?: boolean;
}

export function SearchableSelect({
  options,
  value,
  onChange,
  placeholder = "Select...",
  className,
  triggerClassName,
  disabled = false,
  searchable = true,
}: SearchableSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [menuStyle, setMenuStyle] = useState<React.CSSProperties>({});
  const dropdownRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const selectedOption = options.find(o => o.value === value);

  const updateMenuPosition = useCallback(() => {
    if (!dropdownRef.current) return;
    const rect = dropdownRef.current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUpward = spaceBelow < 260 && rect.top > 260;

    setMenuStyle({
      position: "fixed",
      left: rect.left,
      width: Math.max(rect.width, 180),
      zIndex: 9999,
      ...(openUpward
        ? { bottom: window.innerHeight - rect.top + 4 }
        : { top: rect.bottom + 4 }),
    });
  }, []);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      const target = event.target as Node;
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(target) &&
        (!menuRef.current || !menuRef.current.contains(target))
      ) {
        setIsOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  useLayoutEffect(() => {
    if (!isOpen || disabled) return;
    updateMenuPosition();
    const handleScrollOrResize = (event: Event) => {
      if (menuRef.current && event.target instanceof Node && menuRef.current.contains(event.target)) {
        return;
      }
      updateMenuPosition();
    };
    window.addEventListener("scroll", handleScrollOrResize, true);
    window.addEventListener("resize", updateMenuPosition);
    return () => {
      window.removeEventListener("scroll", handleScrollOrResize, true);
      window.removeEventListener("resize", updateMenuPosition);
    };
  }, [isOpen, disabled, updateMenuPosition]);

  const isDropdownOpen = isOpen && !disabled;

  const filteredOptions = options.filter(option => 
    option.label.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className={cn("relative w-full", className)} ref={dropdownRef}>
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={isDropdownOpen}
        onClick={() => {
          if (!isOpen) updateMenuPosition();
          setIsOpen(prev => !prev);
        }}
        className={cn(
          "w-full flex items-center justify-between rounded-lg border border-border-subtle bg-surface px-3 py-2 text-xs font-bold shadow-sm focus:outline-none focus:ring-2 focus:ring-primary/20 hover:border-primary/50 transition-colors truncate",
          disabled ? "opacity-50 cursor-not-allowed" : "hover:border-primary/50",
          triggerClassName
        )}
      >
        <span className="truncate">
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <LuChevronDown size={14} className={cn("text-muted transition-transform", isDropdownOpen && "rotate-180")} />
      </button>

      {isDropdownOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={menuRef}
            style={menuStyle}
            className="bg-surface rounded-xl border border-border-subtle shadow-2xl overflow-hidden flex flex-col max-h-[260px]"
          >
            {searchable && (
              <div className="p-2 border-b border-border-subtle flex items-center gap-2 bg-surface/50">
                <LuSearch size={14} className="text-muted ml-1" />
                <input
                  type="text"
                  autoFocus
                  placeholder="Search..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full bg-transparent border-none text-xs focus:outline-none placeholder:text-muted/70 text-foreground"
                />
              </div>
            )}
            
            <div role="listbox" className="overflow-y-auto no-scrollbar flex-1 p-1 bg-surface">
              {filteredOptions.length === 0 ? (
                <div className="py-4 text-center text-xs text-muted">
                  No results found
                </div>
              ) : (
                filteredOptions.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    role="option"
                    aria-selected={option.value === value}
                    onClick={() => {
                      onChange(option.value);
                      setIsOpen(false);
                      setSearch("");
                    }}
                    className={cn(
                      "w-full flex items-center justify-between px-3 py-2 text-left text-xs font-bold rounded-lg transition-colors cursor-pointer",
                      value === option.value 
                        ? "bg-[#fab82b] text-[#030f26] font-black shadow-xs hover:bg-[#f7a900]" 
                        : "hover:bg-[#fab82b]/15 hover:text-foreground"
                    )}
                  >
                    <span className="truncate">{option.label}</span>
                    {value === option.value && <LuCheck size={14} className="shrink-0 ml-2" />}
                  </button>
                ))
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
