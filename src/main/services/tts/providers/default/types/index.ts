export interface TTSResponse {
  data: TTSResponseData;
  extra: { log_id: string };
  message: string;
  status_code: number;
  status_msg: string;
}

export interface TTSResponseALT {
  data: string;
  success: boolean;
  error: string;
}

export type TTSResponseData = {
  s_key: string;
  v_str: string;
  duration: string;
  speaker: string;
};

export type SupportedLanguage = "en" | "es";
