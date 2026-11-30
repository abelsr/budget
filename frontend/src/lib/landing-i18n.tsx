import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react"

/**
 * i18n ligero y local de la landing page (ES/EN).
 *
 * Solo la landing necesita dos idiomas; el resto de la app es ES. Este
 * contexto es deliberadamente pequeño: un diccionario tipado por idioma,
 * persistido en localStorage, sin dependencias externas.
 */

export type Lang = "es" | "en"

export const es = {
  nav: {
    features: "Características",
    how: "Cómo funciona",
    privacy: "Privacidad",
    deploy: "Desplegar",
    policy: "Aviso de privacidad",
    login: "Entrar",
    cta: "Crear cuenta",
  },
  hero: {
    badge: "Self-hosted · PWA · Finanzas del hogar",
    title: "El dinero de tu hogar, en un solo lugar",
    titleAccent: "un solo lugar",
    subtitle:
      "Registra gastos e ingresos en segundos, escanea tus tickets con IA y entiende hacia dónde va tu dinero cada mes. Todo en tu propio servidor.",
    ctaPrimary: "Empezar gratis",
    ctaSecondary: "Ver cómo funciona",
    trust: ["Sin cuentas por miembro", "Tus datos, en tu casa", "Multi-dispositivo"],
  },
  features: {
    kicker: "Lo que hace budget",
    title: "Hecho para el día a día de una familia",
    subtitle:
      "Cada función responde una pregunta real. Nada de tableros que no sirven para la vida cotidiana.",
    items: [
      {
        title: "Entrada rápida",
        desc: "Monto, categoría, cuenta y fecha en menos de 10 segundos, desde el móvil.",
      },
      {
        title: "Escáner de tickets con IA",
        desc: "Saca una foto a tu ticket: extrae, revisa y guarda el gasto sin escribir nada.",
      },
      {
        title: "Recurrentes",
        desc: "La renta, el salario y las suscripciones se registran solos cada mes.",
      },
      {
        title: "Presupuestos",
        desc: "Un límite por categoría con semáforo: verde, ámbar y rojo en la barra.",
      },
      {
        title: "Resumen claro",
        desc: "Balance por cuenta, ingresos vs gastos y a dónde se va el dinero.",
      },
      {
        title: "Un hogar, varias personas",
        desc: "Cada quien su cuenta, todas comparten el mismo hogar con un enlace.",
      },
    ],
  },
  showcase: {
    kicker: "Así se ve",
    title: "Tu dashboard, sin ruido",
    subtitle:
      "Una sola figura protagonista: cuánto tienes. Después, cómo va el mes y hacia dónde se va el dinero.",
    caption: "Vista principal del dashboard",
  },
  how: {
    kicker: "Empieza en minutos",
    title: "Tres pasos y ya están registrando",
    steps: [
      {
        title: "Crea tu hogar",
        desc: "Una cuenta por persona; los demás se unen con un enlace de invitación.",
      },
      {
        title: "Agrega cuentas y categorías",
        desc: "Efectivo, tarjetas y tus categorías con color, listas desde el primer día.",
      },
      {
        title: "Registra y mira el resumen",
        desc: "Anota en segundos y deja que el dashboard responda por ti.",
      },
    ],
  },
  privacy: {
    kicker: "Privacidad de verdad",
    title: "Tus datos viven en tu casa",
    subtitle:
      "budget es self-hosted: el código corre en tu servidor y los datos no tocan la nube de nadie.",
    bullets: [
      "PostgreSQL para tus finanzas, MinIO para tus tickets",
      "Backups con un solo script, verificados de punta a punta",
      "Sin telemetría, sin anuncios, sin terceros",
    ],
  },
  deploy: {
    kicker: "Despliega tu instancia",
    title: "Tu propio budget en cuatro pasos",
    subtitle:
      "Todo corre con Docker Compose en tu servidor, detrás de Traefik y un solo puerto: HTTPS con tu dominio o HTTP en tu red local.",
    modes: { domain: "Con dominio (HTTPS)", lan: "Red local, sin dominio" },
    requirements: {
      domain: ["Docker Compose 2.24+", "Un dominio propio", "Puerto 443 abierto"],
      lan: ["Docker Compose 2.24+", "Una IP fija en tu red", "Un puerto libre (80)"],
    },
    lanNote:
      "Sin HTTPS no hay cámara en vivo ni instalación como app, y el tráfico no va cifrado. Úsalo solo en una red de confianza y no abras el puerto a internet.",
    quickTitle: "Instalación rápida",
    quickDesc: "Un asistente en la terminal pregunta lo necesario, genera las claves y arranca budget.",
    manual: "O paso a paso:",
    copy: "Copiar",
    copied: "Copiado",
    guide: "Guía completa de despliegue",
    after: "Después: backups nocturnos, monitoreo y actualizaciones. Todo viene en la guía.",
    steps: {
      domain: [
        {
          title: "Descarga el proyecto",
          desc: "En un servidor Linux con Docker y tu dominio apuntando a él.",
        },
        {
          title: "Genera tus secretos",
          desc: "No hay contraseñas por defecto: cada instancia tiene las suyas.",
        },
        {
          title: "Activa HTTPS con Traefik",
          desc: "Certificado de Let's Encrypt automático, un solo puerto público.",
        },
        {
          title: "Revisa y despliega",
          desc: "El preflight valida tu configuración antes de arrancar.",
        },
      ],
      lan: [
        {
          title: "Descarga el proyecto",
          desc: "En cualquier equipo de tu red con Docker: un NAS, un mini PC o una Raspberry Pi.",
        },
        {
          title: "Genera tus secretos",
          desc: "No hay contraseñas por defecto: cada instancia tiene las suyas.",
        },
        {
          title: "Activa el modo red local",
          desc: "Sin dominio ni certificados: Traefik sirve HTTP en un solo puerto.",
        },
        {
          title: "Revisa y despliega",
          desc: "Abre la IP del servidor desde cualquier dispositivo de tu casa.",
        },
      ],
    },
  },
  cta: {
    title: "Toma el control hoy",
    subtitle: "Gratis, self-hosted y hecho para tu familia.",
    button: "Crear mi hogar",
  },
  footer: {
    tagline: "El dinero de tu hogar, en un solo lugar",
    madeWith: "Hecho con",
    rights: "Todos los derechos reservados.",
  },
}

export type Dict = typeof es

export const en: Dict = {
  nav: {
    features: "Features",
    how: "How it works",
    privacy: "Privacy",
    deploy: "Deploy",
    policy: "Privacy policy",
    login: "Log in",
    cta: "Create account",
  },
  hero: {
    badge: "Self-hosted · PWA · Household finances",
    title: "Your household money, all in one place",
    titleAccent: "all in one place",
    subtitle:
      "Log expenses and income in seconds, scan your receipts with AI and understand where your money goes each month. All on your own server.",
    ctaPrimary: "Get started free",
    ctaSecondary: "See how it works",
    trust: ["One account per member", "Your data, at home", "Multi-device"],
  },
  features: {
    kicker: "What budget does",
    title: "Built for a family's everyday",
    subtitle:
      "Every feature answers a real question. No dashboards that don't serve daily life.",
    items: [
      {
        title: "Quick entry",
        desc: "Amount, category, account and date in under 10 seconds, from your phone.",
      },
      {
        title: "AI receipt scanner",
        desc: "Snap a photo of your receipt: it extracts, you review, and it's logged. No typing.",
      },
      {
        title: "Recurring",
        desc: "Rent, salary and subscriptions record themselves every month.",
      },
      {
        title: "Budgets",
        desc: "A limit per category with a traffic light: green, amber and red in the bar.",
      },
      {
        title: "Clear overview",
        desc: "Balance per account, income vs expenses and where the money goes.",
      },
      {
        title: "One household, many people",
        desc: "Everyone has their own account, all share the same household via a link.",
      },
    ],
  },
  showcase: {
    kicker: "How it looks",
    title: "Your dashboard, without the noise",
    subtitle:
      "One leading figure: how much you have. Then, how the month is going and where the money goes.",
    caption: "Main dashboard view",
  },
  how: {
    kicker: "Start in minutes",
    title: "Three steps and you're logging",
    steps: [
      {
        title: "Create your household",
        desc: "One account per person; everyone else joins with an invitation link.",
      },
      {
        title: "Add accounts and categories",
        desc: "Cash, cards and your color-coded categories, ready from day one.",
      },
      {
        title: "Log and watch the summary",
        desc: "Jot it down in seconds and let the dashboard answer for you.",
      },
    ],
  },
  privacy: {
    kicker: "Real privacy",
    title: "Your data lives at home",
    subtitle:
      "budget is self-hosted: the code runs on your server and the data never touches anyone's cloud.",
    bullets: [
      "PostgreSQL for your finances, MinIO for your receipts",
      "Backups with a single script, verified end to end",
      "No telemetry, no ads, no third parties",
    ],
  },
  deploy: {
    kicker: "Deploy your instance",
    title: "Your own budget in four steps",
    subtitle:
      "Everything runs with Docker Compose on your server, behind Traefik on a single port: HTTPS with your domain or HTTP on your local network.",
    modes: { domain: "With a domain (HTTPS)", lan: "Local network, no domain" },
    requirements: {
      domain: ["Docker Compose 2.24+", "A domain of your own", "Port 443 open"],
      lan: ["Docker Compose 2.24+", "A fixed IP on your network", "A free port (80)"],
    },
    lanNote:
      "Without HTTPS there is no live camera or app install, and traffic is not encrypted. Use it only on a network you trust and never open the port to the internet.",
    quickTitle: "Quick install",
    quickDesc: "A terminal wizard asks what it needs, generates the keys and starts budget.",
    manual: "Or step by step:",
    copy: "Copy",
    copied: "Copied",
    guide: "Full deployment guide",
    after: "Next: nightly backups, monitoring and upgrades. It's all in the guide.",
    steps: {
      domain: [
        {
          title: "Get the project",
          desc: "On a Linux server with Docker and your domain pointing at it.",
        },
        {
          title: "Generate your secrets",
          desc: "There are no default passwords: every instance has its own.",
        },
        {
          title: "Turn on HTTPS with Traefik",
          desc: "Automatic Let's Encrypt certificate, a single public port.",
        },
        {
          title: "Check and deploy",
          desc: "The preflight validates your configuration before starting.",
        },
      ],
      lan: [
        {
          title: "Get the project",
          desc: "On any machine on your network with Docker: a NAS, a mini PC or a Raspberry Pi.",
        },
        {
          title: "Generate your secrets",
          desc: "There are no default passwords: every instance has its own.",
        },
        {
          title: "Turn on local-network mode",
          desc: "No domain, no certificates: Traefik serves HTTP on a single port.",
        },
        {
          title: "Check and deploy",
          desc: "Open the server's IP from any device at home.",
        },
      ],
    },
  },
  cta: {
    title: "Take control today",
    subtitle: "Free, self-hosted and built for your family.",
    button: "Create my household",
  },
  footer: {
    tagline: "Your household money, all in one place",
    madeWith: "Made with",
    rights: "All rights reserved.",
  },
}

const dictionaries: Record<Lang, Dict> = { es, en }

interface LandingI18nContextValue {
  lang: Lang
  t: Dict
  setLang: (lang: Lang) => void
}

const LandingI18nContext = createContext<LandingI18nContextValue | null>(null)

const STORAGE_KEY = "budget-lang"

export function LandingI18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY)
      if (saved === "es" || saved === "en") return saved
    } catch {
      /* localStorage no disponible (SSR/privacy mode) */
    }
    return "es"
  })

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, lang)
    } catch {
      /* noop */
    }
  }, [lang])

  const setLang = (next: Lang) => setLangState(next)

  return (
    <LandingI18nContext.Provider value={{ lang, t: dictionaries[lang], setLang }}>
      {children}
    </LandingI18nContext.Provider>
  )
}

export function useLandingI18n() {
  const ctx = useContext(LandingI18nContext)
  if (!ctx) throw new Error("useLandingI18n must be used within LandingI18nProvider")
  return ctx
}
