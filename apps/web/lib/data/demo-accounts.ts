export type DemoAccount = {
  id: string
  name: string
  detail: string
  email: string
  initials: string
  avatarSrc?: string
  homePath: string
  viewLabel: string
}

export const DEMO_ACCOUNTS: readonly DemoAccount[] = [
  {
    id: "olivia-larsen",
    name: "Olivia Larsen",
    detail: "Operations manager",
    email: "olivia.larsen@kystbyen.example",
    initials: "OL",
    avatarSrc: "/avatar-profile.jpg",
    homePath: "/operate",
    viewLabel: "Operations workspace",
  },
  {
    id: "lars-mikkelsen",
    name: "Lars Mikkelsen",
    detail: "NordRen ApS · Manager",
    email: "lars.mikkelsen@nordren.example",
    initials: "LM",
    homePath: "/service-provider-workspace",
    viewLabel: "Service provider workspace",
  },
]
