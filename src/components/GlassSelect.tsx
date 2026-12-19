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

export interface GlassSelectProps extends NativeSelectLikeProps {
  /** Show a search box inside the menu even for short lists. */
  searchable?: boolean;
  /** Optional leading icon rendered inside the trigger before the label. */
  leadingIcon?: React.ReactNode;
  menuClassName?: string;
  placeholder?: string;
  align?: 'left' | 'right';
}

function computeMenuPosition(
  rect: DOMRect,
  itemCount: number,
  showSearch: boolean,
  minWidth = 180,
  align: 'left' | 'right' = 'left',
) {
  const menuHeight = Math.min(316, Math.max(108, itemCount * 36 + (showSearch ? 52 : 16) + 12));
  const spaceBelow = window.innerHeight - rect.bottom;
  const above = spaceBelow < menuHeight + 12 && rect.top > spaceBelow;
  const width = Math.min(window.innerWidth - 16, Math.max(rect.width, minWidth));
  const rawLeft = align === 'right' ? rect.right - width : rect.left;
  const left = Math.max(8, Math.min(rawLeft, window.innerWidth - width - 8));
  const top = above
    ? Math.max(8, rect.top - menuHeight - 6)
    : Math.min(window.innerHeight - menuHeight - 8, rect.bottom + 6);
  return { left, top, width, above };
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
  leadingIcon,
  menuClassName = '',
  align = 'left',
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
    width: 180,
    above: false,
  });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);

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
    setPos(computeMenuPosition(rect, filtered.length, showSearch, 180, align));
  }, [filtered.length, showSearch, align]);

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

  useEffect(() => {
    if (!open) return;
    const node = optionRefs.current[activeIndex];
    node?.scrollIntoView({ block: 'nearest' });
  }, [open, activeIndex]);

  const openMenu = () => {
    if (disabled) return;
    const selectedIndex = options.findIndex((option) => option.value === currentValue);
    setActiveIndex(selectedIndex >= 0 ? selectedIndex : 0);
    setQuery('');
    setOpen(true);
    window.setTimeout(() => {
      if (showSearch) searchRef.current?.focus();
      else menuRef.current?.focus();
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
          tabIndex={-1}
          data-glass-layer="true"
          aria-label={ariaLabel}
          initial={reducedMotion ? false : { opacity: 0, y: pos.above ? 6 : -6, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: pos.above ? 6 : -6, scale: 0.98 }}
          transition={{ duration: reducedMotion ? 0 : 0.14, ease: [0.22, 1, 0.36, 1] }}
          onKeyDown={onMenuKeyDown}
          className={`fixed z-[80] overflow-hidden rounded-xl border border-[#E07A5F]/25 bg-[#0D0F14]/95 p-1.5 text-[#f8fafc] shadow-[0_24px_60px_rgba(0,0,0,0.68)] backdrop-blur-xl focus:outline-none ${menuClassName}`}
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
                className="h-8 w-full rounded-lg border border-white/[0.08] bg-[#13151B]/90 pl-8 pr-2.5 text-[11px] text-[#f8fafc] placeholder:text-[#64748b] outline-none focus:border-[#E07A5F]/60 focus:outline-none"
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
                  ref={(el) => {
                    optionRefs.current[index] = el;
                  }}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  disabled={option.disabled}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => commit(option)}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11.5px] slotix-transition cursor-pointer focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40 ${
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
        className={`relative !flex items-center justify-between gap-2 !rounded-xl !border !border-[#2A2E39] !bg-[#13151B]/90 px-3 py-1.5 text-left text-[#f8fafc] shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] outline-none hover:!border-[#E07A5F]/50 focus-visible:!outline-none focus-visible:!border-[#E07A5F]/60 disabled:cursor-not-allowed disabled:opacity-50 slotix-transition cursor-pointer ${
          open ? '!border-[#E07A5F]/60' : ''
        } ${className}`}
      >
        <span className="flex min-w-0 items-center gap-2">
          {leadingIcon && <span className="shrink-0 text-[#94a3b8]">{leadingIcon}</span>}
          <span className="truncate">
            {selected ? selected.label : placeholder ? placeholder : 'Select...'}
          </span>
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

export interface GlassDropdownItem {
  id: string;
  label: string;
  subtitle?: string;
  icon?: React.ComponentType<{ className?: string }>;
  active?: boolean;
  disabled?: boolean;
  tone?: 'default' | 'danger';
  dividerBefore?: boolean;
  onSelect: () => void;
}

export interface GlassDropdownProps {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  trigger: (args: { open: boolean; toggle: () => void; onKeyDown: (e: React.KeyboardEvent) => void }) => React.ReactNode;
  items: GlassDropdownItem[];
  header?: React.ReactNode;
  footer?: React.ReactNode;
  searchable?: boolean;
  searchPlaceholder?: string;
  emptyLabel?: string;
  align?: 'left' | 'right';
  minMenuWidth?: number;
  menuClassName?: string;
  ariaLabel?: string;
  className?: string;
}

/**
 * Shared floating glass dropdown menu for navigation, facility switching, workspace
 * switching, and account/profile actions. Supports portals, keyboard nav, search,
 * outside-click/Escape dismissal, and prefers-reduced-motion.
 */
export function GlassDropdown({
  open,
  onOpenChange,
  trigger,
  items,
  header,
  footer,
  searchable,
  searchPlaceholder = 'Filter options...',
  emptyLabel = 'No options',
  align = 'right',
  minMenuWidth = 240,
  menuClassName = '',
  ariaLabel,
  className = '',
}: GlassDropdownProps) {
  const reducedMotion = useReducedMotion();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [pos, setPos] = useState({ left: 0, top: 0, width: minMenuWidth, above: false });
  const triggerWrapRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const showSearch = searchable || items.length > 7;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        (item.subtitle ? item.subtitle.toLowerCase().includes(q) : false),
    );
  }, [items, query]);

  const place = useCallback(() => {
    const rect = triggerWrapRef.current?.getBoundingClientRect();
    if (!rect) return;
    setPos(computeMenuPosition(rect, filtered.length + (header ? 2 : 0) + (footer ? 1 : 0), showSearch, minMenuWidth, align));
  }, [filtered.length, header, footer, showSearch, minMenuWidth, align]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    const idx = items.findIndex((item) => item.active && !item.disabled);
    setActiveIndex(idx >= 0 ? idx : 0);
    place();
    window.setTimeout(() => {
      if (showSearch) searchRef.current?.focus();
      else menuRef.current?.focus();
    }, 0);
  }, [open, items, place, showSearch]);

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
      if (triggerWrapRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      onOpenChange(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (!open) return;
    itemRefs.current[activeIndex]?.scrollIntoView({ block: 'nearest' });
  }, [open, activeIndex]);

  const focusTrigger = () => {
    const btn = triggerWrapRef.current?.querySelector('button') as HTMLButtonElement | null;
    btn?.focus();
  };

  const handleMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const enabled = filtered.filter((item) => !item.disabled);
    if (event.key === 'Escape') {
      event.preventDefault();
      onOpenChange(false);
      focusTrigger();
      return;
    }
    if (event.key === 'Tab') {
      onOpenChange(false);
      return;
    }
    if (!enabled.length) return;
    const current = filtered[activeIndex];
    const enabledIdx = Math.max(
      0,
      enabled.findIndex((item) => item.id === current?.id),
    );
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      const next = enabled[(enabledIdx + 1) % enabled.length];
      setActiveIndex(filtered.findIndex((item) => item.id === next.id));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      const next = enabled[(enabledIdx - 1 + enabled.length) % enabled.length];
      setActiveIndex(filtered.findIndex((item) => item.id === next.id));
    } else if (event.key === 'Home') {
      event.preventDefault();
      setActiveIndex(filtered.findIndex((item) => item.id === enabled[0].id));
    } else if (event.key === 'End') {
      event.preventDefault();
      const last = enabled[enabled.length - 1];
      setActiveIndex(filtered.findIndex((item) => item.id === last.id));
    } else if (event.key === 'Enter') {
      const target = event.target as HTMLElement | null;
      if (target && target.tagName === 'INPUT' && activeIndex < 0) return;
      event.preventDefault();
      const item = filtered[activeIndex];
      if (item && !item.disabled) {
        onOpenChange(false);
        item.onSelect();
      }
    }
  };

  const handleTriggerKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) onOpenChange(true);
    } else if (event.key === 'Escape' && open) {
      event.preventDefault();
      onOpenChange(false);
    }
  };

  const menu = (
    <AnimatePresence>
      {open && (
        <motion.div
          ref={menuRef}
          key="glass-dropdown-menu"
          role="menu"
          tabIndex={-1}
          data-glass-layer="true"
          aria-label={ariaLabel}
          initial={reducedMotion ? false : { opacity: 0, y: pos.above ? 6 : -6, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: pos.above ? 6 : -6, scale: 0.98 }}
          transition={{ duration: reducedMotion ? 0 : 0.14, ease: [0.22, 1, 0.36, 1] }}
          onKeyDown={handleMenuKeyDown}
          className={`fixed z-[80] overflow-hidden rounded-xl border border-[#E07A5F]/25 bg-[#0D0F14]/95 p-1.5 text-[#f8fafc] shadow-[0_24px_60px_rgba(0,0,0,0.68)] backdrop-blur-xl focus:outline-none ${menuClassName}`}
          style={{
            left: pos.left,
            top: pos.top,
            width: pos.width,
            transformOrigin: pos.above ? 'bottom right' : 'top right',
          }}
        >
          <div
            className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/25 to-transparent"
            aria-hidden="true"
          />
          {header}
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
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
                className="h-8 w-full rounded-lg border border-white/[0.08] bg-[#13151B]/90 pl-8 pr-2.5 text-[11px] text-[#f8fafc] placeholder:text-[#64748b] outline-none focus:border-[#E07A5F]/60 focus:outline-none"
              />
            </div>
          )}
          <div className="obs-scroll max-h-[260px] space-y-0.5 overflow-y-auto pr-0.5">
            {filtered.length === 0 && (
              <div className="px-2.5 py-2 text-[11px] text-[#64748b]">{emptyLabel}</div>
            )}
            {filtered.map((item, index) => {
              const Icon = item.icon;
              const isActive = index === activeIndex;
              const isDanger = item.tone === 'danger';
              return (
                <React.Fragment key={item.id}>
                  {item.dividerBefore && !query && (
                    <div className="my-1 h-px bg-white/[0.07]" aria-hidden="true" />
                  )}
                  <button
                    ref={(el) => {
                      itemRefs.current[index] = el;
                    }}
                    type="button"
                    role="menuitem"
                    disabled={item.disabled}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => {
                      if (item.disabled) return;
                      onOpenChange(false);
                      item.onSelect();
                    }}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left slotix-transition cursor-pointer focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-45 ${
                      isDanger
                        ? isActive
                          ? 'bg-rose-500/12 text-rose-200'
                          : 'text-rose-300 hover:bg-rose-500/10 hover:text-rose-200'
                        : isActive
                          ? 'bg-[#E07A5F]/12'
                          : 'hover:bg-white/[0.04]'
                    }`}
                  >
                    {Icon ? (
                      <Icon
                        className={`h-3.5 w-3.5 shrink-0 ${
                          isDanger
                            ? 'text-rose-300'
                            : item.active
                              ? 'text-[#F28C6B]'
                              : 'text-[#94a3b8]'
                        }`}
                      />
                    ) : (
                      <span
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                          item.active ? 'bg-[#F28C6B]' : 'bg-transparent'
                        }`}
                        aria-hidden="true"
                      />
                    )}
                    <span className="min-w-0 flex-1">
                      <span
                        className={`block truncate text-[12px] font-medium ${
                          isDanger
                            ? 'text-rose-200'
                            : item.active
                              ? 'text-[#F28C6B]'
                              : 'text-[#f8fafc]'
                        }`}
                      >
                        {item.label}
                      </span>
                      {item.subtitle && (
                        <span className="block truncate text-[10.5px] text-[#64748b]">
                          {item.subtitle}
                        </span>
                      )}
                    </span>
                    {item.active && !isDanger && (
                      <Check className="h-3.5 w-3.5 shrink-0 text-[#F28C6B]" aria-hidden="true" />
                    )}
                  </button>
                </React.Fragment>
              );
            })}
          </div>
          {footer}
        </motion.div>
      )}
    </AnimatePresence>
  );

  return (
    <div ref={triggerWrapRef} className={`relative ${className}`}>
      {trigger({
        open,
        toggle: () => onOpenChange(!open),
        onKeyDown: handleTriggerKeyDown,
      })}
      {typeof document !== 'undefined' ? createPortal(menu, document.body) : null}
    </div>
  );
}

export default GlassSelect;
