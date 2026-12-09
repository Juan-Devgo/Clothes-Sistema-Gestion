/** Íconos SVG de la app (Material Symbols y Heroicons, como en la app anterior). */

interface IconProps {
  className?: string;
}

const material = { xmlns: 'http://www.w3.org/2000/svg', viewBox: '0 -960 960 960', fill: 'currentColor', 'aria-hidden': true } as const;
const outline = {
  xmlns: 'http://www.w3.org/2000/svg',
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
} as const;

export function MenuIcon({ className = 'size-5.5' }: IconProps) {
  return (
    <svg {...material} className={className}>
      <path d="M120-240v-80h720v80zm0-200v-80h720v80zm0-200v-80h720v80z" />
    </svg>
  );
}

export function AddIcon({ className = 'size-6' }: IconProps) {
  return (
    <svg {...material} className={className}>
      <path d="M440-440H200v-80h240v-240h80v240h240v80H520v240h-80z" />
    </svg>
  );
}

export function FilterIcon({ className = 'size-6' }: IconProps) {
  return (
    <svg {...material} className={className}>
      <path d="M440-120v-240h80v80h320v80H520v80zm-320-80v-80h240v80zm160-160v-80H120v-80h160v-80h80v240zm160-80v-80h400v80zm160-160v-240h80v80h160v80H680v80zm-480-80v-80h400v80z" />
    </svg>
  );
}

export function DownloadIcon({ className = 'size-6' }: IconProps) {
  return (
    <svg {...material} className={className}>
      <path d="M480-320 280-520l56-58 104 104v-326h80v326l104-104 56 58zM240-160q-33 0-56.5-23.5T160-240v-120h80v120h480v-120h80v120q0 33-23.5 56.5T720-160z" />
    </svg>
  );
}

export function CopyIcon({ className = 'size-6' }: IconProps) {
  return (
    <svg {...material} className={className}>
      <path d="M360-240q-33 0-56.5-23.5T280-320v-480q0-33 23.5-56.5T360-880h360q33 0 56.5 23.5T800-800v480q0 33-23.5 56.5T720-240zm0-80h360v-480H360zM200-80q-33 0-56.5-23.5T120-160v-560h80v560h440v80zm160-240v-480z" />
    </svg>
  );
}

export function UploadIcon({ className = 'size-6' }: IconProps) {
  return (
    <svg {...material} className={className}>
      <path d="M440-320v-326L336-542l-56-58 200-200 200 200-56 58-104-104v326zM240-160q-33 0-56.5-23.5T160-240v-120h80v120h480v-120h80v120q0 33-23.5 56.5T720-160z" />
    </svg>
  );
}

export function DeleteIcon({ className = 'size-6' }: IconProps) {
  return (
    <svg {...material} className={className}>
      <path d="M280-120q-33 0-56.5-23.5T200-200v-520h-40v-80h200v-40h240v40h200v80h-40v520q0 33-23.5 56.5T680-120zm400-600H280v520h400zM360-280h80v-360h-80zm160 0h80v-360h-80zM280-720v520z" />
    </svg>
  );
}

export function EditIcon({ className = 'size-6' }: IconProps) {
  return (
    <svg {...material} className={className}>
      <path d="M200-120q-33 0-56.5-23.5T120-200v-560q0-33 23.5-56.5T200-840h357l-80 80H200v560h560v-278l80-80v358q0 33-23.5 56.5T760-120zm160-240v-170l367-367q12-12 27-18t30-6q16 0 30.5 6t26.5 18l56 57q11 12 17 26.5t6 29.5-5.5 29.5T897-728L530-360zm481-424-56-56zM440-440h56l232-232-28-28-29-28-231 231zm260-260-29-28zl28 28z" />
    </svg>
  );
}

export function CategoryIcon({ className = 'size-6' }: IconProps) {
  return (
    <svg {...outline} className={className}>
      <path d="M4 6a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6Zm10 0a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2a2 2 0 0 1-2 2h-2a2 2 0 0 1-2-2V6ZM4 16a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2Zm10 0a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2a2 2 0 0 1-2 2h-2a2 2 0 0 1-2-2v-2Z" />
    </svg>
  );
}

export function CloseIcon({ className = 'size-3.5' }: IconProps) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" aria-hidden className={className}>
      <path d="M6.28 5.22a.75.75 0 0 0-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 1 0 1.06 1.06L10 11.06l3.72 3.72a.75.75 0 1 0 1.06-1.06L11.06 10l3.72-3.72a.75.75 0 0 0-1.06-1.06L10 8.94 6.28 5.22Z" />
    </svg>
  );
}

export function ChevronLeftIcon({ className = 'size-5' }: IconProps) {
  return (
    <svg {...outline} className={className}>
      <path d="m15 18-6-6 6-6" />
    </svg>
  );
}

export function ChevronDownIcon({ className = 'size-5' }: IconProps) {
  return (
    <svg {...outline} className={className}>
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

export function ChevronRightIcon({ className = 'size-5' }: IconProps) {
  return (
    <svg {...outline} className={className}>
      <path d="m9 18 6-6-6-6" />
    </svg>
  );
}

export function ChevronsLeftIcon({ className = 'size-5' }: IconProps) {
  return (
    <svg {...outline} className={className}>
      <path d="m11 17-5-5 5-5M18 17l-5-5 5-5" />
    </svg>
  );
}

export function ChevronsRightIcon({ className = 'size-5' }: IconProps) {
  return (
    <svg {...outline} className={className}>
      <path d="m13 17 5-5-5-5M6 17l5-5-5-5" />
    </svg>
  );
}

/** Flechas de orden: resalta la dirección activa */
export function SortIcon({ direction, className = 'size-4' }: IconProps & { direction: 'asc' | 'desc' | false }) {
  return (
    <svg {...outline} className={className}>
      <path d="m7 9 5-5 5 5" className={direction === 'asc' ? 'text-gray-900' : 'text-gray-300'} />
      <path d="m7 15 5 5 5-5" className={direction === 'desc' ? 'text-gray-900' : 'text-gray-300'} />
    </svg>
  );
}

/** Íconos de trazo de 24×24 de los formularios y encabezados de la app anterior */
function strokeIcon(d: string, defaultClass = 'size-4') {
  return function StrokeIcon({ className = defaultClass }: IconProps) {
    return (
      <svg {...outline} className={className}>
        <path d={d} />
      </svg>
    );
  };
}

function materialIcon(d: string, defaultClass = 'size-6') {
  return function MaterialIcon({ className = defaultClass }: IconProps) {
    return (
      <svg {...material} className={className}>
        <path d={d} />
      </svg>
    );
  };
}

export const PersonIcon = strokeIcon('M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0m-4 7a7 7 0 0 0-7 7h14a7 7 0 0 0-7-7', 'size-8');
export const TagIcon = strokeIcon(
  'M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 0 1 0 2.828l-7 7a2 2 0 0 1-2.828 0l-7-7A2 2 0 0 1 3 12V7a4 4 0 0 1 4-4',
);
export const PhoneIcon = strokeIcon(
  'M3 5a2 2 0 0 1 2-2h3.28a1 1 0 0 1 .948.684l1.498 4.493a1 1 0 0 1-.502 1.21l-2.257 1.13a11.04 11.04 0 0 0 5.516 5.516l1.13-2.257a1 1 0 0 1 1.21-.502l4.493 1.498a1 1 0 0 1 .684.949V19a2 2 0 0 1-2 2h-1C9.716 21 3 14.284 3 6z',
);
export const EmailIcon = strokeIcon(
  'm3 8 7.89 5.26a2 2 0 0 0 2.22 0L21 8M5 19h14a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2',
);
export const HomeIcon = strokeIcon('m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM9 22V12h6v10');
export const DescriptionIcon = strokeIcon('M4 6h16M4 12h16M4 18h7');
export const CheckedIcon = strokeIcon('m5 13 4 4L19 7', 'size-6');
export const WarningIcon = strokeIcon(
  'M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3',
  'size-8 text-red-600',
);
export const BoxIcon = strokeIcon('m20 7-8-4-8 4m16 0-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4', 'size-6');
export const DollarIcon = strokeIcon(
  'M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0',
  'size-6',
);
export const HeartIcon = strokeIcon(
  'M4.318 6.318a4.5 4.5 0 0 0 0 6.364L12 20.364l7.682-7.682a4.5 4.5 0 0 0-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 0 0-6.364 0',
  'size-6',
);
export const CalendarIcon = materialIcon(
  'M200-80q-33 0-56.5-23.5T120-160v-560q0-33 23.5-56.5T200-800h40v-80h80v80h320v-80h80v80h40q33 0 56.5 23.5T840-720v560q0 33-23.5 56.5T760-80H200Zm0-80h560v-400H200v400Zm0-480h560v-80H200v80Zm0 0v-80 80Z',
);
export const CakeIcon = materialIcon(
  'M160-80q-17 0-28.5-11.5T120-120v-200q0-33 23.5-56.5T200-400v-160q0-33 23.5-56.5T280-640h160v-58q-18-12-29-29t-11-41q0-15 6-29.5t18-26.5l56-56 56 56q12 12 18 26.5t6 29.5q0 24-11 41t-29 29v58h160q33 0 56.5 23.5T760-560v160q33 0 56.5 23.5T840-320v200q0 17-11.5 28.5T800-80zm120-320h400v-160H280zm-80 240h560v-160H200zm80-240h400zm-80 240h560zm560-240H200z',
);
export const LinkIcon = materialIcon(
  'M200-120q-33 0-56.5-23.5T120-200v-560q0-33 23.5-56.5T200-840h280v80H200v560h560v-280h80v280q0 33-23.5 56.5T760-120zm188-212-56-56 372-372H560v-80h280v280h-80v-144z',
);
export const ImageIcon = materialIcon(
  'M200-120q-33 0-56.5-23.5T120-200v-560q0-33 23.5-56.5T200-840h560q33 0 56.5 23.5T840-760v560q0 33-23.5 56.5T760-120zm0-80h560v-560H200zm40-80h480L570-480 450-320l-90-120zm-40 80v-560z',
);
export const RemoveIcon = materialIcon('M200-440v-80h560v80z');
export const CameraIcon = materialIcon(
  'M480-260q75 0 127.5-52.5T660-440q0-75-52.5-127.5T480-620q-75 0-127.5 52.5T300-440q0 75 52.5 127.5T480-260m0-80q-42 0-71-29t-29-71 29-71 71-29 71 29 29 71-29 71-71 29M160-120q-33 0-56.5-23.5T80-200v-480q0-33 23.5-56.5T160-760h126l74-80h240l74 80h126q33 0 56.5 23.5T880-680v480q0 33-23.5 56.5T800-120z',
);
export const CartIcon = materialIcon(
  'M280-80q-33 0-56.5-23.5T200-160q0-33 23.5-56.5T280-240q33 0 56.5 23.5T360-160q0 33-23.5 56.5T280-80Zm400 0q-33 0-56.5-23.5T600-160q0-33 23.5-56.5T680-240q33 0 56.5 23.5T760-160q0 33-23.5 56.5T680-80ZM246-720l96 200h280l110-200H246Zm-38-80h590q23 0 35 20.5t1 41.5L692-482q-11 20-29.5 31T622-440H324l-44 80h480v80H280q-45 0-68-39.5t-2-78.5l54-98-144-304H40v-80h130l38 80Zm134 280h280-280Z',
);

/** Marca de WhatsApp (la misma de la app anterior) */
export function WhatsappIcon({ className = 'size-5' }: IconProps) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M17.47 14.38c-.3-.15-1.76-.87-2.03-.97s-.47-.15-.67.15-.77.96-.94 1.16-.35.22-.65.07a8.1 8.1 0 0 1-2.39-1.47 9 9 0 0 1-1.65-2.06c-.17-.3-.02-.46.13-.61s.3-.35.45-.52.2-.3.3-.5.05-.37-.02-.52-.67-1.61-.92-2.2c-.24-.58-.48-.5-.67-.51h-.57c-.2 0-.52.07-.79.37s-1.04 1.02-1.04 2.48 1.07 2.88 1.22 3.08 2.1 3.2 5.08 4.49c.71.3 1.26.49 1.69.63.71.22 1.36.19 1.87.12.57-.09 1.76-.72 2-1.41s.25-1.29.18-1.41-.27-.22-.57-.37M12.05 21.8h-.01a9.8 9.8 0 0 1-4.99-1.37l-.36-.21-3.71.97.99-3.62-.23-.37A9.8 9.8 0 0 1 2.2 12.05C2.2 6.62 6.62 2.2 12.06 2.2a9.8 9.8 0 0 1 6.96 2.89 9.8 9.8 0 0 1 2.88 6.97c0 5.43-4.42 9.85-9.85 9.85M20.6 3.49A11.8 11.8 0 0 0 12.05 0C5.5 0 .18 5.33.17 11.88c0 2.09.55 4.14 1.59 5.94L.08 24l6.33-1.66a11.9 11.9 0 0 0 5.67 1.45h.01c6.55 0 11.88-5.33 11.88-11.88 0-3.17-1.24-6.16-3.48-8.4" />
    </svg>
  );
}
