import { useEffect, useRef, useState, type KeyboardEvent } from "react"
import { Link } from "react-router-dom"
import {
  ArrowRight,
  BookOpen,
  Check,
  Copy,
  Database,
  Globe,
  PieChart,
  RefreshCw,
  ScanLine,
  Server,
  ShieldAlert,
  ShieldCheck,
  Target,
  Terminal,
  Users,
  Zap,
} from "lucide-react"
import { motion } from "motion/react"

import { BrandMark } from "@/components/BrandMark"
import { ProductPreview } from "@/components/ProductPreview"
import { copyText } from "@/lib/clipboard"
import { useLandingI18n, type Lang } from "@/lib/landing-i18n"
import { springAppear } from "@/lib/springs"

/**
 * Landing pública de budget. Sin sesión, sin app shell.
 *
 * Estructura: hero (texto, comando de instalación y vista previa del producto) →
 * características → cómo funciona → privacidad → despliegue → CTA → footer. Todo vive en
 * los tokens del tema; la única superficie con gradiente de marca es la
 * tarjeta del CTA, que reutiliza `.hero-card` de la app.
 */

const NAV_ANCHORS = [
  { key: "features", href: "#caracteristicas" },
  { key: "how", href: "#como-funciona" },
  { key: "privacy", href: "#privacidad" },
  { key: "deploy", href: "#desplegar" },
] as const

function LangToggle() {
  const { lang, setLang } = useLandingI18n()
  const options: { value: Lang; label: string }[] = [
    { value: "es", label: "ES" },
    { value: "en", label: "EN" },
  ]
  return (
    <div
      role="group"
      aria-label="Idioma / Language"
      className="flex rounded-full bg-secondary p-1"
    >
      {options.map(({ value, label }) => (
        <button
          key={value}
          type="button"
          onClick={() => setLang(value)}
          aria-pressed={lang === value}
          className={`relative rounded-full px-3 py-1 text-[13px] font-semibold transition-colors ${
            lang === value ? "text-foreground" : "text-muted-foreground"
          }`}
        >
          {lang === value && (
            <motion.span
              layoutId="lang-pill"
              transition={springAppear}
              className="segment-thumb absolute inset-0 rounded-full"
            />
          )}
          <span className="relative">{label}</span>
        </button>
      ))}
    </div>
  )
}

function Nav() {
  const { t } = useLandingI18n()
  return (
    <header className="sticky top-0 z-50 border-b border-border/60 bg-background/70 backdrop-blur-xl">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <BrandMark size={28} />

        <nav className="hidden items-center gap-6 md:flex" aria-label="Principal">
          {NAV_ANCHORS.map(({ key, href }) => (
            <a
              key={key}
              href={href}
              className="text-[14px] font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              {t.nav[key]}
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-2 sm:gap-3">
          <LangToggle />
          <Link
            to="/login"
            className="hidden rounded-full px-4 py-2 text-[14px] font-semibold text-foreground transition-colors hover:bg-secondary sm:inline-flex"
          >
            {t.nav.login}
          </Link>
          <Link
            to="/login"
            className="pressable inline-flex h-10 items-center gap-1.5 rounded-full bg-foreground px-4 text-[14px] font-semibold text-background transition-opacity hover:opacity-90"
          >
            {t.nav.cta}
            <ArrowRight size={16} />
          </Link>
        </div>
      </div>
    </header>
  )
}

function Hero() {
  const { t } = useLandingI18n()
  const [titleBefore, titleAfter] = t.hero.title.split(t.hero.titleAccent)
  return (
    <section className="relative overflow-hidden">
      <div className="ambient-glow" aria-hidden="true" />
      <div className="relative mx-auto grid w-full max-w-6xl grid-cols-[minmax(0,1fr)] items-center gap-14 px-4 pt-16 pb-20 sm:px-6 lg:grid-cols-[1.1fr_1fr] lg:gap-10 lg:pt-24 lg:pb-28">
        <div className="flex flex-col items-center text-center lg:items-start lg:text-left">
          <motion.p
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={springAppear}
            className="inline-flex items-center gap-2 rounded-full border border-border bg-card/60 px-3.5 py-1.5 text-[12px] font-medium text-muted-foreground backdrop-blur"
          >
            <span className="size-1.5 rounded-full bg-income" />
            {t.hero.badge}
          </motion.p>

          <motion.h1
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ ...springAppear, delay: 0.08 }}
            className="mt-6 max-w-xl text-[44px] leading-[1.02] font-semibold tracking-[-0.045em] sm:text-[60px] lg:text-[68px]"
          >
            <span className="text-gradient">{titleBefore}</span>
            <span className="text-gradient-brand whitespace-nowrap">{t.hero.titleAccent}</span>
            <span className="text-gradient">{titleAfter}</span>
          </motion.h1>

          <motion.p
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ ...springAppear, delay: 0.16 }}
            className="mt-6 max-w-lg text-[16px] leading-relaxed text-muted-foreground sm:text-[18px]"
          >
            {t.hero.subtitle}
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ ...springAppear, delay: 0.24 }}
            className="mt-9 flex w-full flex-col items-center gap-3 sm:w-auto sm:flex-row"
          >
            <Link
              to="/login"
              className="pressable inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-foreground px-6 text-[15px] font-semibold text-background shadow-[0_8px_24px_-8px_color-mix(in_srgb,var(--foreground)_40%,transparent)] transition-opacity hover:opacity-90 sm:w-auto"
            >
              {t.hero.ctaPrimary}
              <ArrowRight size={18} />
            </Link>
            <a
              href="#como-funciona"
              className="pressable inline-flex h-12 w-full items-center justify-center gap-2 rounded-full border border-border bg-card/60 px-6 text-[15px] font-semibold backdrop-blur transition-colors hover:bg-secondary sm:w-auto"
            >
              {t.hero.ctaSecondary}
            </a>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ ...springAppear, delay: 0.3 }}
            className="mt-8 w-full max-w-xl"
          >
            <p className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[13px] font-medium text-muted-foreground lg:justify-start">
              <span className="inline-flex items-center gap-1.5">
                <Terminal size={14} className="text-primary" />
                {t.hero.install}
              </span>
              <a
                href="#desplegar"
                className="inline-flex items-center gap-1 text-foreground underline-offset-4 hover:underline"
              >
                {t.hero.installManual}
                <ArrowRight size={13} />
              </a>
            </p>
            <div className="dark mt-2.5 flex items-center gap-2 rounded-xl border border-white/10 bg-[#0b0b0d] py-1.5 pr-1.5 pl-4 text-left text-foreground shadow-[0_12px_32px_-16px_rgba(0,0,0,0.6)]">
              <code className="min-w-0 flex-1 py-1.5 font-mono text-[12.5px] leading-relaxed">
                <span className="text-income select-none">$ </span>
                {/* Line breaks only after "/" so the URL wraps at readable points. */}
                {INSTALL_COMMAND.split("/").map((part, i, parts) => (
                  <span key={i}>
                    {part}
                    {i < parts.length - 1 && (
                      <>
                        /<wbr />
                      </>
                    )}
                  </span>
                ))}
              </code>
              <CopyButton text={INSTALL_COMMAND} label={t.deploy.copy} doneLabel={t.deploy.copied} />
            </div>
          </motion.div>

          <motion.ul
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ ...springAppear, delay: 0.38 }}
            className="mt-6 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 lg:justify-start"
          >
            {t.hero.trust.map((item) => (
              <li key={item} className="flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground">
                <Check size={14} strokeWidth={3} className="text-income" />
                {item}
              </li>
            ))}
          </motion.ul>
        </div>

        <ProductPreview label={t.showcase.caption} />
      </div>
    </section>
  )
}

function SectionKicker({ children }: { children: string }) {
  return (
    <p className="text-[12px] font-semibold tracking-[0.16em] text-primary uppercase">
      {children}
    </p>
  )
}

function SectionTitle({ children }: { children: string }) {
  return (
    <h2 className="text-gradient mx-auto mt-3 max-w-2xl text-[32px] leading-[1.1] font-semibold tracking-[-0.035em] sm:text-[44px]">
      {children}
    </h2>
  )
}

function SectionIntro({
  kicker,
  title,
  subtitle,
}: {
  kicker: string
  title: string
  subtitle?: string
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.4 }}
      transition={springAppear}
      className="mx-auto max-w-2xl text-center"
    >
      <SectionKicker>{kicker}</SectionKicker>
      <SectionTitle>{title}</SectionTitle>
      {subtitle && (
        <p className="mt-4 text-[16px] leading-relaxed text-muted-foreground">
          {subtitle}
        </p>
      )}
    </motion.div>
  )
}

const FEATURE_ICONS = [Zap, ScanLine, RefreshCw, Target, PieChart, Users]

function Features() {
  const { t } = useLandingI18n()
  return (
    <section
      id="caracteristicas"
      className="scroll-mt-20 border-t border-border/60 bg-background pt-20 pb-24 lg:pt-28 lg:pb-28"
    >
      <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">
        <SectionIntro
          kicker={t.features.kicker}
          title={t.features.title}
          subtitle={t.features.subtitle}
        />
        <div className="mt-14 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {t.features.items.map((item, i) => {
            const Icon = FEATURE_ICONS[i]
            return (
              <motion.article
                key={item.title}
                initial={{ opacity: 0, y: 24 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.3 }}
                transition={{ ...springAppear, delay: (i % 3) * 0.07 }}
                className={`group card-sheen relative overflow-hidden rounded-[1.25rem] border border-border bg-card p-6 transition-colors hover:border-primary/30 ${i === 0 || i === 4 ? "lg:col-span-2" : ""}`}
              >
                <span aria-hidden="true" className="pointer-events-none absolute -top-16 -right-16 size-40 rounded-full bg-primary/10 opacity-0 blur-2xl transition-opacity group-hover:opacity-100" />
                <span className="relative flex size-10 items-center justify-center rounded-xl border border-border bg-secondary text-foreground">
                  <Icon size={19} />
                </span>
                <h3 className="relative mt-5 text-[16px] font-semibold tracking-[-0.01em]">
                  {item.title}
                </h3>
                <p className="relative mt-1.5 text-[14px] leading-relaxed text-muted-foreground">
                  {item.desc}
                </p>
              </motion.article>
            )
          })}
        </div>
      </div>
    </section>
  )
}

function HowItWorks() {
  const { t } = useLandingI18n()
  return (
    <section
      id="como-funciona"
      className="scroll-mt-20 border-t border-border/60 pb-24"
    >
      <div className="mx-auto w-full max-w-6xl px-4 pt-20 sm:px-6 lg:pt-24">
        <SectionIntro kicker={t.how.kicker} title={t.how.title} />
        <ol className="mt-14 grid gap-4 md:grid-cols-3">
          {t.how.steps.map((step, i) => (
            <motion.li
              key={step.title}
              initial={{ opacity: 0, y: 24 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.4 }}
              transition={{ ...springAppear, delay: i * 0.08 }}
              className="card-sheen relative rounded-[1.25rem] border border-border bg-card p-6"
            >
              <span className="tnum text-gradient-brand text-[34px] leading-none font-semibold tracking-tight">
                0{i + 1}
              </span>
              <h3 className="mt-4 text-[17px] font-semibold tracking-[-0.01em]">
                {step.title}
              </h3>
              <p className="mt-1.5 text-[14px] leading-relaxed text-muted-foreground">
                {step.desc}
              </p>
            </motion.li>
          ))}
        </ol>
      </div>
    </section>
  )
}

const PRIVACY_ICONS = [Server, ShieldCheck, Database]

function Privacy() {
  const { t } = useLandingI18n()
  return (
    <section id="privacidad" className="scroll-mt-20 border-t border-border/60">
      <div className="mx-auto w-full max-w-6xl px-4 py-20 sm:px-6 lg:py-28">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.3 }}
          transition={springAppear}
          className="card-sheen relative grid gap-10 overflow-hidden rounded-[1.75rem] border border-border bg-card p-6 sm:p-10 lg:grid-cols-2 lg:p-14"
        >
          <div aria-hidden="true" className="pointer-events-none absolute -top-32 -left-24 size-96 rounded-full bg-primary/10 blur-3xl" />
          <div className="relative">
            <p className="inline-flex items-center gap-2 rounded-full border border-border bg-secondary px-3.5 py-1.5 text-[12px] font-semibold text-muted-foreground">
              <ShieldCheck size={14} className="text-income" />
              {t.privacy.kicker}
            </p>
            <h2 className="text-gradient mt-5 max-w-md text-[32px] leading-[1.1] font-semibold tracking-[-0.035em] sm:text-[44px]">
              {t.privacy.title}
            </h2>
            <p className="mt-4 max-w-md text-[16px] leading-relaxed text-muted-foreground">
              {t.privacy.subtitle}
            </p>
            <ul className="mt-8 flex flex-col gap-3">
              {t.privacy.bullets.map((item, i) => {
                const Icon = PRIVACY_ICONS[i]
                return (
                  <li key={item} className="flex items-start gap-3">
                    <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-secondary">
                      <Icon size={15} />
                    </span>
                    <span className="pt-1 text-[14px] font-medium">{item}</span>
                  </li>
                )
              })}
            </ul>
          </div>

          <div className="relative flex items-center">
            <div className="dark w-full overflow-hidden rounded-2xl border border-white/10 bg-[#0b0b0d] text-foreground shadow-2xl">
              <div className="flex items-center gap-1.5 border-b border-white/10 px-4 py-3">
                <span className="size-2.5 rounded-full bg-white/15" />
                <span className="size-2.5 rounded-full bg-white/15" />
                <span className="size-2.5 rounded-full bg-white/15" />
                <span className="ml-3 text-[12px] text-muted-foreground">/opt/services/budget</span>
              </div>
              <div className="space-y-2 p-5 font-mono text-[13px] leading-relaxed">
                <p><span className="text-income">$</span> docker compose up -d</p>
                <p className="flex items-center gap-2 text-muted-foreground"><Globe size={13} /> nginx · SPA · PWA <span className="ml-auto text-income">✓</span></p>
                <p className="flex items-center gap-2 text-muted-foreground"><Server size={13} /> FastAPI · JWT <span className="ml-auto text-income">✓</span></p>
                <p className="flex items-center gap-2 text-muted-foreground"><Database size={13} /> PostgreSQL · MinIO <span className="ml-auto text-income">✓</span></p>
                <p className="pt-1 text-muted-foreground">budget listo en <span className="text-foreground">http://casa.local</span></p>
              </div>
            </div>
          </div>
        </motion.div>
      </div>
    </section>
  )
}

const DEPLOY_GUIDE_URL = "https://github.com/abelsr/budget/blob/main/docs/deploy.md"
const INSTALL_COMMAND =
  "curl -fsSL https://raw.githubusercontent.com/abelsr/budget/main/scripts/install.sh | bash"

/**
 * Comandos de cada paso del despliegue. Son iguales en ES y EN (código), así
 * que viven aquí y no en el diccionario; el orden coincide con `t.deploy.steps`.
 * `shell` se muestra con prompt `$`; `env` es contenido del archivo .env.
 * Las líneas que empiezan con `#` son comentarios y no se copian.
 */
type DeployMode = "domain" | "lan"
type Snippet = { file: string; kind: "shell" | "env"; lines: string[] }

const CLONE: Snippet = {
  file: "terminal",
  kind: "shell",
  lines: [
    "sudo mkdir -p /opt/services/budget",
    'sudo chown "$USER": /opt/services/budget',
    "git clone https://github.com/abelsr/budget.git /opt/services/budget",
    "cd /opt/services/budget && cp .env.example .env",
  ],
}
const SECRETS: Snippet = {
  file: ".env",
  kind: "env",
  lines: [
    "# openssl rand -hex 32",
    "JWT_SECRET=…",
    "POSTGRES_PASSWORD=…",
    "MINIO_ROOT_USER=budget",
    "MINIO_ROOT_PASSWORD=…",
  ],
}
const startSnippet = (url: string): Snippet => ({
  file: "terminal",
  kind: "shell",
  lines: ["scripts/preflight.sh", "docker compose up -d --build --wait", `# → ${url}`],
})

/**
 * Comandos de cada paso del despliegue por modo. Son iguales en ES y EN
 * (código), así que viven aquí y no en el diccionario; el orden coincide con
 * `t.deploy.steps[mode]`. `shell` se muestra con prompt `$`; `env` es
 * contenido del archivo .env. Las líneas con `#` son comentarios y no se copian.
 */
const DEPLOY_SNIPPETS: Record<DeployMode, Snippet[]> = {
  domain: [
    CLONE,
    SECRETS,
    {
      file: ".env",
      kind: "env",
      lines: [
        "COMPOSE_FILE=docker-compose.yml:docker-compose.traefik.yml",
        "DOMAIN=budget.example.com",
        "ACME_EMAIL=you@example.com",
        'CORS_ORIGINS=["https://budget.example.com"]',
        "SESSION_COOKIE_SECURE=true",
      ],
    },
    startSnippet("https://budget.example.com"),
  ],
  lan: [
    CLONE,
    SECRETS,
    {
      file: ".env",
      kind: "env",
      lines: ["COMPOSE_FILE=docker-compose.yml:docker-compose.lan.yml", "LAN_PUBLISH=80"],
    },
    startSnippet("http://192.168.1.50"),
  ],
}

const DEPLOY_MODES: DeployMode[] = ["domain", "lan"]

function CopyButton({ text, label, doneLabel }: { text: string; label: string; doneLabel: string }) {
  const [copied, setCopied] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  async function onCopy() {
    // copyText falls back to execCommand on plain HTTP, where
    // navigator.clipboard does not exist.
    if (!(await copyText(text))) return
    setCopied(true)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setCopied(false), 1600)
  }

  return (
    <button
      type="button"
      onClick={onCopy}
      className="ml-auto inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-[12px] font-medium text-muted-foreground transition-colors hover:bg-white/10 hover:text-foreground"
    >
      {copied ? <Check size={13} className="text-income" /> : <Copy size={13} />}
      <span aria-live="polite">{copied ? doneLabel : label}</span>
    </button>
  )
}

function Deploy() {
  const { t } = useLandingI18n()
  const [mode, setMode] = useState<DeployMode>("domain")
  const [active, setActive] = useState(0)
  const tabs = useRef<(HTMLButtonElement | null)[]>([])
  const snippet = DEPLOY_SNIPPETS[mode][active]
  const copyText = snippet.lines.filter((line) => !line.startsWith("#")).join("\n")

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const last = DEPLOY_SNIPPETS[mode].length - 1
    const next =
      event.key === "ArrowDown" || event.key === "ArrowRight"
        ? active === last ? 0 : active + 1
        : event.key === "ArrowUp" || event.key === "ArrowLeft"
          ? active === 0 ? last : active - 1
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? last
              : null
    if (next === null) return
    event.preventDefault()
    setActive(next)
    tabs.current[next]?.focus()
  }

  return (
    <section id="desplegar" className="scroll-mt-20 border-t border-border/60 pb-24">
      <div className="mx-auto w-full max-w-6xl px-4 pt-20 sm:px-6 lg:pt-24">
        <SectionIntro kicker={t.deploy.kicker} title={t.deploy.title} subtitle={t.deploy.subtitle} />

        <div className="mt-8 flex justify-center">
          <div role="group" aria-label={t.deploy.kicker} className="flex flex-col rounded-2xl bg-secondary p-1 sm:flex-row sm:rounded-full">
            {DEPLOY_MODES.map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => setMode(value)}
                aria-pressed={mode === value}
                className={`relative rounded-xl px-4 py-2 text-[14px] font-semibold transition-colors sm:rounded-full ${
                  mode === value ? "text-foreground" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {mode === value && (
                  <motion.span
                    layoutId="deploy-mode"
                    transition={springAppear}
                    className="segment-thumb absolute inset-0 rounded-xl sm:rounded-full"
                  />
                )}
                <span className="relative">{t.deploy.modes[value]}</span>
              </button>
            ))}
          </div>
        </div>

        <ul className="mt-5 flex flex-wrap items-center justify-center gap-2">
          {t.deploy.requirements[mode].map((item) => (
            <li
              key={item}
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1 text-[12px] font-medium text-muted-foreground"
            >
              <Check size={12} strokeWidth={3} className="text-income" />
              {item}
            </li>
          ))}
        </ul>

        <motion.div
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.25 }}
          transition={springAppear}
          className="mt-10 grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-6"
        >
          <div role="tablist" aria-orientation="vertical" aria-label={t.deploy.kicker} className="flex flex-col gap-2">
            {t.deploy.steps[mode].map((step, i) => {
              const selected = i === active
              return (
                <button
                  key={i}
                  ref={(el) => {
                    tabs.current[i] = el
                  }}
                  type="button"
                  role="tab"
                  id={`deploy-tab-${i}`}
                  aria-selected={selected}
                  aria-controls="deploy-panel"
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setActive(i)}
                  onKeyDown={onKeyDown}
                  className={`pressable flex items-start gap-4 rounded-[1.25rem] border p-4 text-left transition-colors sm:p-5 ${
                    selected
                      ? "card-sheen border-primary/40 bg-card"
                      : "border-transparent hover:bg-card/60"
                  }`}
                >
                  <span
                    className={`tnum flex size-9 shrink-0 items-center justify-center rounded-full text-[14px] font-semibold ${
                      selected ? "bg-brand text-white" : "bg-secondary text-muted-foreground"
                    }`}
                  >
                    {i + 1}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[16px] font-semibold tracking-[-0.01em]">{step.title}</span>
                    <span className="mt-1 block text-[14px] leading-relaxed text-muted-foreground">{step.desc}</span>
                  </span>
                </button>
              )
            })}
          </div>

          <div className="flex flex-col gap-4">
            <div
              role="tabpanel"
              id="deploy-panel"
              aria-labelledby={`deploy-tab-${active}`}
              className="dark flex min-h-44 flex-1 lg:min-h-64 flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#0b0b0d] text-foreground shadow-2xl"
            >
              <div className="flex items-center gap-1.5 border-b border-white/10 px-4 py-2.5">
                <span className="size-2.5 rounded-full bg-white/15" />
                <span className="size-2.5 rounded-full bg-white/15" />
                <span className="size-2.5 rounded-full bg-white/15" />
                <span className="ml-3 font-mono text-[12px] text-muted-foreground">{snippet.file}</span>
                <CopyButton key={`${mode}-${active}`} text={copyText} label={t.deploy.copy} doneLabel={t.deploy.copied} />
              </div>
              <pre className="overflow-x-auto p-5 font-mono text-[13px] leading-relaxed">
                {snippet.lines.map((line) => (
                  <motion.div
                    key={`${mode}-${active}-${line}`}
                    initial={{ opacity: 0, x: -6 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={springAppear}
                    className="whitespace-pre"
                  >
                    {line.startsWith("#") ? (
                      <span className="text-muted-foreground">{line}</span>
                    ) : snippet.kind === "shell" ? (
                      <>
                        <span className="text-income select-none">$ </span>
                        {line}
                      </>
                    ) : (
                      <>
                        <span className="text-primary">{line.slice(0, line.indexOf("="))}</span>
                        <span className="text-muted-foreground">=</span>
                        {line.slice(line.indexOf("=") + 1)}
                      </>
                    )}
                  </motion.div>
                ))}
              </pre>
            </div>

            {mode === "lan" && (
              <p className="flex items-start gap-2.5 rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 text-[13px] leading-relaxed">
                <ShieldAlert size={16} className="mt-0.5 shrink-0 text-warning" />
                {t.deploy.lanNote}
              </p>
            )}

            <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-[13px] leading-relaxed text-muted-foreground">{t.deploy.after}</p>
              <a
                href={DEPLOY_GUIDE_URL}
                target="_blank"
                rel="noreferrer"
                className="pressable inline-flex h-10 shrink-0 items-center gap-2 rounded-full border border-border bg-card px-4 text-[14px] font-semibold transition-colors hover:bg-secondary"
              >
                <BookOpen size={16} />
                {t.deploy.guide}
                <ArrowRight size={15} />
              </a>
            </div>
          </div>
        </motion.div>
      </div>
    </section>
  )
}

function CtaBand() {
  const { t } = useLandingI18n()
  return (
    <section className="mx-auto w-full max-w-6xl px-4 pt-4 pb-28 sm:px-6">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.5 }}
        transition={springAppear}
        className="hero-card px-6 py-16 text-center sm:px-12 lg:py-20"
      >
        <h2 className="relative mx-auto max-w-xl text-[32px] leading-[1.1] font-semibold tracking-[-0.035em] sm:text-[44px]">
          {t.cta.title}
        </h2>
        <p className="relative mt-3 text-[16px] font-medium text-white/85">
          {t.cta.subtitle}
        </p>
        <Link
          to="/login"
          className="pressable relative mt-8 inline-flex h-12 items-center gap-2 rounded-full bg-white px-7 text-[15px] font-semibold text-[#0b1f52] transition-opacity hover:opacity-90"
        >
          {t.cta.button}
          <ArrowRight size={18} />
        </Link>
      </motion.div>
    </section>
  )
}

function Footer() {
  const { t } = useLandingI18n()
  return (
    <footer className="border-t border-border/60 pb-10">
      <div className="mx-auto flex w-full max-w-6xl flex-col items-center gap-4 px-4 pt-10 sm:px-6">
        <BrandMark size={26} />
        <p className="text-center text-[13px] text-muted-foreground">
          {t.footer.tagline}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
          {NAV_ANCHORS.map(({ key, href }) => (
            <a
              key={key}
              href={href}
              className="text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              {t.nav[key]}
            </a>
          ))}
          <Link
            to="/privacy"
            className="text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            {t.nav.policy}
          </Link>
        </div>
        <p className="text-[12px] text-muted-foreground/70">
          © {new Date().getFullYear()} budget · {t.footer.rights}
        </p>
      </div>
    </footer>
  )
}

export function LandingPage() {
  return (
    <div className="min-h-dvh bg-background">
      <Nav />
      <main>
        <Hero />
        <Features />
        <HowItWorks />
        <Privacy />
        <Deploy />
        <CtaBand />
      </main>
      <Footer />
    </div>
  )
}
