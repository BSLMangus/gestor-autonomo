/**
 * Desactiva temporalmente las entradas de interfaz del escáner de cámara (documentos y OCR de tickets).
 * La subida de archivos (PDF/imagen) dentro de las carpetas de Documentos y los servicios internos
 * de escaneo/OCR se conservan intactos para poder reactivarlos cambiando esta bandera a `true`.
 */
export const DOCUMENT_SCANNER_UI_ENABLED = false;
