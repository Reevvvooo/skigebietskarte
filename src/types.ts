export interface Webcam {
  titel: string;
  url: string;
}

export interface Resort {
  id: string;
  name: string;
  region: string;
  land: "DE" | "AT" | "CH" | "LI" | "FR" | "IT";
  lon: number;
  lat: number;
  pistenKm: number;
  maxHoeheM: number;
  talHoeheM: number | null;
  website: string | null;
  webcams: Webcam[];
  snowReport: string | null;
  /** Offizieller Pistenplan (Seite, interaktive Karte oder PDF) */
  pistenplan?: string;
  verified: boolean;
  /** Herkunft von Pistenkilometern und Höhen */
  quelle?: string;
  verbund?: string;
  /** Bei zusammengefassten Gebieten: welche Teilgebiete eingerechnet sind */
  teilgebiete?: string;
  /** Hinweis auf unsichere Angaben */
  hinweis?: string;
  /** Abweichender Zielpunkt fürs Auto-Routing (z. B. Talstation statt Gletscher) */
  anfahrt?: { name: string; lat: number; lon: number };
}

export interface StartPoint {
  name: string;
  lon: number;
  lat: number;
}

export interface ResortData {
  start: StartPoint;
  resorts: Resort[];
}
