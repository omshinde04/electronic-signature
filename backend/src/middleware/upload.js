import multer from 'multer';
import { AppError } from '../utils/appError.js';
import { MAX_PDF_BYTES } from '../services/pdfService.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_PDF_BYTES,
    files: 1,
  },
  fileFilter(_req, file, callback) {
    const allowedMimes = ['application/pdf', 'application/x-pdf'];
    const lowerName = (file.originalname || '').toLowerCase();
    if (!allowedMimes.includes(file.mimetype) && !lowerName.endsWith('.pdf')) {
      return callback(new AppError(422, 'Only PDF files are accepted', 'INVALID_FILE_TYPE'));
    }
    callback(null, true);
  },
});

/**
 * Multer middleware wrapper converting size/upload errors into structured AppErrors.
 */
export function singlePdfUpload(fieldName = 'file') {
  return (req, res, next) => {
    upload.single(fieldName)(req, res, (err) => {
      if (!err) return next();
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return next(new AppError(413, 'PDF exceeds 15 MB upload limit', 'FILE_TOO_LARGE'));
        }
        return next(new AppError(400, err.message, 'UPLOAD_ERROR'));
      }
      return next(err);
    });
  };
}
