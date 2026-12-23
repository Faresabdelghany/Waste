// The citizen portal's sign-in (#291 C20, #382): a Portal Account binds a
// Login to a Customer, never to a User Account. The access token hook names
// the Customer in the token beside the company, under this claim, and only a
// portal token carries it: the office's guard refuses a token that does, and
// the portal's door asks for it. The web reads the same claim to tell the two
// kinds of session apart before it asks the API anything; the API, which
// verifies the token and looks the account up on every request, decides.

/** The claim of `app_metadata` that names a portal token's Customer. */
export const PORTAL_CUSTOMER_CLAIM = "customer_id"

/** Where the web serves the portal, and where a portal session is landed. */
export const PORTAL_PATH = "/portal"

/** What an office route tells a portal token: a portal Login reaches the portal's routes alone. */
export const PORTAL_LOGIN_ON_OFFICE_ROUTE = "This is a portal login: it reaches the citizen portal's routes alone"

/** What the portal's door tells a token naming no Customer, or one whose Portal Account is not active: no portal account here. */
export const NO_PORTAL_ACCOUNT = "No active portal account in this company is bound to this login for that customer"

/** What an invitation naming an address the company's office already signs in with is told: a Login is one kind. */
export const ADDRESS_IS_AN_OFFICE_LOGIN = "This address is a User Account's here; a Login is a User Account's or a Portal Account's, never both"

/** What an invitation of an inactive customer is told: a Customer who is no longer served is not given a way in. */
export const CUSTOMER_NOT_ACTIVE_FOR_PORTAL = "The customer is inactive; a portal account is given to an active customer only"
