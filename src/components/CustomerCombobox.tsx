import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import { normalizeName } from '../lib/nameNormalization';

interface CustomerComboboxProps {
  id: string;
  value: string;
  options: string[];
  placeholder: string;
  ariaLabel: string;
  optionsLabel?: string;
  required?: boolean;
  onChange: (value: string) => void;
}

export function CustomerCombobox({ id, value, options, placeholder, ariaLabel, optionsLabel, required = false, onChange }: CustomerComboboxProps) {
  const { t } = useLanguage();
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const normalizedValue = normalizeName(value);
  const filteredOptions = useMemo(
    () => options.filter((name) => normalizeName(name).includes(normalizedValue)),
    [options, normalizedValue],
  );
  const listId = `${id}-suggestions`;

  useEffect(() => {
    if (!isOpen) return undefined;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) setIsOpen(false);
    };
    document.addEventListener('pointerdown', closeOnOutsidePointer);
    return () => document.removeEventListener('pointerdown', closeOnOutsidePointer);
  }, [isOpen]);

  const selectOption = (name: string) => {
    onChange(name);
    setIsOpen(false);
    setActiveIndex(-1);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setIsOpen(true);
      setActiveIndex((current) => filteredOptions.length ? (current + 1) % filteredOptions.length : -1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setIsOpen(true);
      setActiveIndex((current) => filteredOptions.length ? (current <= 0 ? filteredOptions.length - 1 : current - 1) : -1);
    } else if (event.key === 'Escape') {
      setIsOpen(false);
      setActiveIndex(-1);
    } else if (event.key === 'Enter' && isOpen && activeIndex >= 0 && filteredOptions[activeIndex]) {
      event.preventDefault();
      selectOption(filteredOptions[activeIndex]);
    }
  };

  return (
    <div className="customer-combobox" ref={wrapperRef}>
      <input
        id={id}
        className="customer-combobox-input"
        type="text"
        value={value}
        placeholder={placeholder}
        aria-label={ariaLabel}
        aria-autocomplete="list"
        aria-expanded={isOpen}
        aria-controls={listId}
        aria-activedescendant={isOpen && activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined}
        role="combobox"
        required={required}
        autoComplete="off"
        onFocus={() => { setIsOpen(true); setActiveIndex(-1); }}
        onBlur={() => setIsOpen(false)}
        onChange={(event) => { onChange(event.target.value); setIsOpen(true); setActiveIndex(-1); }}
        onKeyDown={handleKeyDown}
      />
      <ChevronDown className="customer-combobox-chevron" size={15} aria-hidden="true" />
      {isOpen && (
        <div className="customer-combobox-menu" id={listId} role="listbox" aria-label={t('registeredCustomers')}>
          <div className="customer-combobox-heading">{optionsLabel ?? t('registeredCustomers')}</div>
          {filteredOptions.length ? filteredOptions.map((name, index) => {
            const isSelected = normalizeName(name) === normalizedValue;
            return (
              <div
                id={`${listId}-${index}`}
                className={`customer-combobox-option${activeIndex === index ? ' is-active' : ''}${isSelected ? ' is-selected' : ''}`}
                key={name}
                role="option"
                aria-selected={isSelected}
                onMouseEnter={() => setActiveIndex(index)}
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => selectOption(name)}
              >
                <span>{name}</span>
                {isSelected && <Check size={15} aria-hidden="true" />}
              </div>
            );
          }) : (
            <div className="customer-combobox-empty" role="presentation">
              {options.length ? t('noCustomerMatches') : t('noCustomersYet')}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
