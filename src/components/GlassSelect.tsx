import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Check, ChevronDown, Search } from 'lucide-react';

export interface GlassSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

interface NativeSelectLikeProps
  extends Omit<
    React.SelectHTMLAttributes<HTMLSelectElement>,
    'onChange' | 'size' | 'multiple' | 'children'
  > {
  children?: React.ReactNode;
  onChange?: (event: { target: { value: string }; currentTarget: { value: string } }) => void;
}

function collectOptions(children: React.ReactNode, out: GlassSelectOption[] = []) {
  React.Children.forEach(children, (child) => {
    if (child === null || child === undefined || typeof child === 'boolean') return;
    if (Array.isArray(child)) {
      collectOptions(child, out);
      return;
    }
    if (!React.isValidElement(child)) return;
    const props = child.props as {
      value?: unknown;
      disabled?: boolean;
      children?: React.ReactNode;
    };
    if (child.type === 'option') {
      const raw =
        props.value !== undefined && props.value !== null
          ? String(props.value)
          : textOf(props.children);
      out.push({
        value: raw,
        label: textOf(props.children) || raw,
        disabled: Boolean(props.disabled),
      });
      return;
    }
    if (child.type === 'optgroup' || props.children !== undefined) {
      collectOptions(props.children, out);
    }
  });
  return out;
}

function textOf(node: React.ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (React.isValidElement(node)) {
    return textOf((node.props as { children?: React.ReactNode }).children);
  }
  return '';
}

interface GlassSelectProps extends NativeSelectLikeProps {
  /** Show a search box inside the menu even for short lists. */
  searchable?: boolean;
  menuClassName?: string;
  placeholder?: string;
}

/**
 * Shared dark-glass select. Drop-in replacement for native <select>: it accepts
 * <option> children and an onChange handler that reads event.target.value.
 */
export function GlassSelect({
  children,
  className = '',
  value,
  defaultValue,
  onChange,
  disabled,
  placeholder,
  searchable,
  menuClassName = '',
  id,
  name,
  title,
  style,
  'aria-label': ariaLabel,
  ...rest
}: GlassSelectProps) {
  const reducedMotion = useReducedMotion();
  const options = useMemo(() => collectOptions(children), [children]);
  const isControlled = value !== undefined;
  const [innerValue, setInnerValue] = useState(() =>
    defaultValue !== undefined ? String(defaultValue) : (options[0]?.value ?? ''),
  );
  const currentValue = isControlled ? String(value ?? '') : innerValue;
  const selected = options.find((option) => option.value === currentValue);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [pos, setPos] = useState<{ left: number; top: number; width: number; above: boolean }>({
    left: 0,
    top: 0,
    width: 0,
    above: false,
  });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const showSearch = searchable || options.length > 7;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (option) =>
        option.label.toLowerCase().includes(q) || option.value.toLowerCase().includes(q),
    );
  }, [options, query]);

  const place = useCallback(() => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const menuHeight = Math.min(300, Math.max(120, filtered.length * 34 + (showSearch ? 54 : 16) + 12));
    const spaceBelow = window.innerHeight - rect.bottom;
    const above = spaceBelow < menuHeight + 12 && rect.top > spaceBelow;
    const width = Math.max(rect.width, 180);
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    const top = above
      ? Math.max(8, rect.top - menuHeight - 6)
      : Math.min(window.innerHeight - menuHeight - 8, rect.bottom + 6);
    setPos({ left, top, width, above });
  }, [filtered.length, showSearch]);

  useEffect(() => {
    if (!open) return;
    place();
    const onScroll = () => place();
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
    };
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  const openMenu = () => {
    if (disabled) return;
    const selectedIndex = options.findIndex((option) => option.value === currentValue);
    setActiveIndex(selectedIndex >= 0 ? selectedIndex : 0);
    setQuery('');
    setOpen(true);
    window.setTimeout(() => {
      if (showSearch) searchRef.current?.focus();
    }, 0);
  };

  const closeMenu = (focusTrigger = false) => {
    setOpen(false);
    if (focusTrigger) triggerRef.current?.focus();
  };

  const commit = (option: GlassSelectOption) => {
    if (option.disabled) return;
    if (!isControlled) setInnerValue(option.value);
    onChange?.({ target: { value: option.value }, currentTarget: { value: option.value } });
    closeMenu(true);
  };

  const onTriggerKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (!open) openMenu();
    }
  };

  const onMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const enabled = filtered.filter((option) => !option.disabled);
    if (!enabled.length) {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeMenu(true);
      }
      return;
    }
    const currentNode = filtered[activeIndex];
    const currentEnabledIdx = Math.max(
      0,
      enabled.findIndex((option) => option.value === currentNode?.value),
    );
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      const next = enabled[(currentEnabledIdx + 1) % enabled.length];
      setActiveIndex(filtered.findIndex((option) => option.value === next.value));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      const next = enabled[(currentEnabledIdx - 1 + enabled.length) % enabled.length];
      setActiveIndex(filtered.findIndex((option) => option.value === next.value));
    } else if (event.key === 'Home') {
      event.preventDefault();
      setActiveIndex(filtered.findIndex((option) => option.value === enabled[0].value));
    } else if (event.key === 'End') {
      event.preventDefault();
      const last = enabled[enabled.length - 1];
      setActiveIndex(filtered.findIndex((option) => option.value === last.value));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const option = filtered[activeIndex];
      if (option) commit(option);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      closeMenu(true);
    } else if (event.key === 'Tab') {
      setOpen(false);
    }
  };

  const menu = (
    <AnimatePresence>
      {open && (
        <motion.div
          ref={menuRef}
          key="glass-select-menu"
          role="listbox"
          data-glass-layer="true"
          aria-label={ariaLabel}
          initial={reducedMotion ? false : { opacity: 0, y: pos.above ? 6 : -6, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: pos.above ? 6 : -6, scale: 0.98 }}
          transition={{ duration: reducedMotion ? 0 : 0.14, ease: [0.22, 1, 0.36, 1] }}
          onKeyDown={onMenuKeyDown}
          className={`fixed z-[70] overflow-hidden rounded-xl border border-[#E07A5F]/25 bg-[#0D0F14]/95 p-1.5 text-[#f8fafc] shadow-[0_24px_60px_rgba(0,0,0,0.68)] backdrop-blur-xl ${menuClassName}`}
          style={{
            left: pos.left,
            top: pos.top,
            width: pos.width,
            transformOrigin: pos.above ? 'bottom center' : 'top center',
          }}
        >
          <div
            className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/25 to-transparent"
            aria-hidden="true"
          />
          {showSearch && (
            <div className="relative mb-1.5">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#94a3b8]"
                aria-hidden="true"
              />
              <input
                ref={searchRef}
                type="text"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setActiveIndex(0);
                }}
                placeholder="Search..."
                aria-label="Search options"
                className="h-8 w-full rounded-lg border border-white/[0.08] bg-[#13151B]/90 pl-8 pr-2.5 text-[11px] text-[#f8fafc] placeholder:text-[#64748b] outline-none focus:border-[#E07A5F]/50"
              />
            </div>
          )}
          <div className="obs-scroll max-h-[240px] space-y-0.5 overflow-y-auto pr-0.5">
            {filtered.length === 0 && (
              <div className="px-2.5 py-2 text-[11px] text-[#94a3b8]">No matches</div>
            )}
            {filtered.map((option, index) => {
              const isSelected = option.value === currentValue;
              const isActive = index === activeIndex;
              return (
                <button
                  key={`${option.value}-${index}`}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  disabled={option.disabled}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => commit(option)}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11.5px] slotix-transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 ${
                    isActive ? 'bg-[#E07A5F]/12' : ''
                  } ${
                    isSelected
                      ? 'font-semibold text-[#F28C6B]'
                      : 'text-[#cbd5e1] hover:text-[#f8fafc]'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                        isSelected ? 'bg-[#F28C6B]' : 'bg-transparent'
                      }`}
                      aria-hidden="true"
                    />
                    <span className="truncate">{option.label}</span>
                  </span>
                  {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-[#F28C6B]" aria-hidden="true" />}
                </button>
              );
            })}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        name={name}
        title={title}
        style={style}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        aria-controls={rest['aria-controls']}
        disabled={disabled}
        onClick={() => (open ? closeMenu() : openMenu())}
        onKeyDown={onTriggerKeyDown}
        className={`relative !flex items-center justify-between gap-2 !rounded-xl !border !border-[#2A2E39] !bg-[#13151B]/90 px-3 py-2 text-left text-[#f8fafc] shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] outline-none hover:!border-[#E07A5F]/50 focus-visible:!border-[#E07A5F]/60 disabled:cursor-not-allowed disabled:opacity-50 slotix-transition cursor-pointer ${
          open ? '!border-[#E07A5F]/60' : ''
        } ${className}`}
      >
        <span className="truncate">
          {selected ? selected.label : placeholder ? placeholder : 'Select...'}
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-[#94a3b8] transition-transform duration-200 ${
            open ? 'rotate-180 text-[#F28C6B]' : ''
          }`}
          aria-hidden="true"
        />
      </button>
      {typeof document !== 'undefined' ? createPortal(menu, document.body) : null}
    </>
  );
}

export default GlassSelect;
