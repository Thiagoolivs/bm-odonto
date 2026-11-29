// Estado do filme, compartilhado entre o DOM e a cena 3D (sem importar three.js,
// para a cena continuar num pacote carregado sob demanda).

export type ShapeKey = "oval" | "quadrado" | "triangular";

export const film = {
  /** 0..1 ao longo da abertura + capítulos */
  progress: 0,
  /** mouse normalizado (-1..1) */
  mx: 0,
  my: 0,
  /** momento (s, relógio do GSAP) em que a entrada começa; -1 = ainda não */
  introAt: -1,
  reduced: false,
  /** 1 = desktop (lente à direita), 0 = celular */
  wide: 1,
  shade: { lens: "#fdfaf3", tooth: "#f5f0e6" },
  shape: "oval" as ShapeKey,
};

// prévia determinística (gravação de vídeo): window.__film / window.__macroT
(window as unknown as { __film?: typeof film }).__film = film;
