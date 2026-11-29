# BM Odontologia — landing page (rascunho v3)

Site escuro, no clima de fotografia de produto de joalheria: uma lente de resina em 3D, em macro,
conduz um "filme" guiado pela rolagem. Depois, as fotos e os vídeos reais da clínica.

**Stack:** React 19 · Vite 8 · TypeScript · Tailwind 4 · React Three Fiber + drei + postprocessing ·
GSAP ScrollTrigger · Lenis. Decisões de identidade em [`CLAUDE.md`](./CLAUDE.md).

## A experiência

1. **Abertura** — contador enquanto a cena carrega; a lente surge do escuro, o foco "puxa" e uma luz
   quente atravessa a borda.
2. **Filme na rolagem** (um único canvas fixo):
   - *Avaliação* — a câmera se aproxima e a luz percorre a lente;
   - *Planejamento individual* — a lente fica de perfil; tons BL1–A2 e formatos mudam a peça no próprio filme;
   - *Aplicação* — a arcada surge da penumbra e a lente pousa no incisivo central.
3. **Técnicas**, **Resultados** (fotos e vídeos reais, com luz de estúdio que segue o cursor),
   **Doutores**, **Depoimentos**, **Localização + FAQ** e rodapé com os responsáveis técnicos.

Nada de controles sobre o 3D: ele reage à rolagem e a um parallax leve do mouse.

## Rodar

```bash
npm install
npm run dev        # http://localhost:5173
npm run build
npm start          # serve dist/ em $PORT (Railway)
```

`?3d=1` força o 3D em máquinas sem GPU. Sem GPU (WebGL emulado na CPU), o site mostra pôsteres estáticos
de cada capítulo (`public/media/film-*.webp`).

## Vídeo real na abertura (opcional)

Roteiro de gravação em [`docs/roteiro-gravacao.md`](./docs/roteiro-gravacao.md). Com o vídeo pronto,
coloque o arquivo em `public/media/` e preencha `HERO_FOOTAGE` em `src/content.ts` — a abertura passa a usar
o vídeo e o filme 3D continua na rolagem.

## Deploy (Railway)

O serviço publica a `main` (`railway.json`: build `npm run build`, start `npm start`).

## Antes de publicar oficialmente

- [ ] Confirmar com a clínica o WhatsApp **(11) 97352-4548** (`src/content.ts`).
- [ ] Remover o `noindex` do `index.html` e liberar `public/robots.txt`.

## Código de Ética Odontológica

Sem preços, descontos, parcelamento ou formas de pagamento; sem a expressão de comparação proibida;
sem promessa de resultado; CROs visíveis; renderizações e simulações marcadas como ilustrativas; casos
clínicos com a nota de autorização dos pacientes.
