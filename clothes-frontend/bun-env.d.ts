// Tipos de los imports de archivos que resuelve el bundler de Bun.

declare module '*.svg' {
  /** Ruta del archivo */
  const path: `${string}.svg`;
  export = path;
}

declare module '*.jpg' {
  const path: string;
  export = path;
}

declare module '*.png' {
  const path: string;
  export = path;
}

declare module '*.module.css' {
  const classes: { readonly [key: string]: string };
  export = classes;
}
