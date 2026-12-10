export interface GoogleTokenResponse {
  access_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
  error_description?: string;
}

export interface GoogleTokenClient {
  requestAccessToken: (options?: { prompt?: string; hint?: string }) => void;
}

export interface GooglePickerDocument {
  id?: string;
  name?: string;
  mimeType?: string;
}

export interface GooglePickerResult {
  action?: string;
  docs?: GooglePickerDocument[];
}

export interface GooglePickerInstance {
  setVisible: (visible: boolean) => void;
}

export interface GooglePickerView {
  setMimeTypes: (mimeTypes: string) => GooglePickerView;
  setIncludeFolders: (include: boolean) => GooglePickerView;
}

export interface GooglePickerBuilder {
  setAppId: (appId: string) => GooglePickerBuilder;
  setOAuthToken: (token: string) => GooglePickerBuilder;
  setDeveloperKey: (key: string) => GooglePickerBuilder;
  setTitle: (title: string) => GooglePickerBuilder;
  addView: (view: GooglePickerView) => GooglePickerBuilder;
  setCallback: (callback: (data: GooglePickerResult) => void) => GooglePickerBuilder;
  build: () => GooglePickerInstance;
}

export interface GooglePickerApi {
  Action: { PICKED: string; CANCEL: string };
  ViewId: { DOCS: string };
  DocsView: new (viewId: string) => GooglePickerView;
  PickerBuilder: new () => GooglePickerBuilder;
}

export interface GoogleApiLoader {
  load: (
    api: string,
    options: {
      callback: () => void;
      onerror?: () => void;
      timeout?: number;
      ontimeout?: () => void;
    }
  ) => void;
}

export interface GoogleOAuthApi {
  initTokenClient: (options: {
    client_id: string;
    scope: string;
    callback: (response: GoogleTokenResponse) => void;
    error_callback?: (error: { type?: string; message?: string }) => void;
  }) => GoogleTokenClient;
}

export interface GoogleBrowserApi {
  accounts?: { oauth2?: GoogleOAuthApi };
  picker?: GooglePickerApi;
}

declare global {
  interface Window {
    google?: GoogleBrowserApi;
    gapi?: GoogleApiLoader;
  }
}
