declare module 'argusjs' {
  export interface ArgusJSImportClient {
    get: (url: string) => Promise<Response>
    post: (url: string, data: unknown) => Promise<Response>
    put: (url: string, data: unknown) => Promise<Response>
    patch: (url: string, data: unknown) => Promise<Response>
    delete: (url: string) => Promise<Response>
    graphQL: (query: string) => Promise<Response>
    mdrUrl: () => string
    stewardshipOrganisation: () => string | null
  }

  export function initArgusJS(): Promise<ArgusJSImportClient>
}
