export interface ImageItem {
  key: string;
  name: string;
  size: number;
  type: string;
  uploadedAt: string;
  uploadedBy: string;
  url: string;
}

export interface ImagePage {
  images: ImageItem[];
  cursor: string | null;
  searched: boolean;
}
