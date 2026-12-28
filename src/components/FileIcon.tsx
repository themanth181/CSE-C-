import {
  File,
  FileArchive,
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileText,
  Link2,
  Presentation,
} from 'lucide-react';
import type { FileCategory } from '../lib/types';

export function FileTypeIcon({
  category,
  className = 'w-5 h-5',
}: {
  category: FileCategory;
  className?: string;
}) {
  switch (category) {
    case 'pdf':
    case 'document':
      return <FileText className={className} />;
    case 'slides':
      return <Presentation className={className} />;
    case 'code':
      return <FileCode2 className={className} />;
    case 'image':
      return <FileImage className={className} />;
    case 'spreadsheet':
      return <FileSpreadsheet className={className} />;
    case 'archive':
      return <FileArchive className={className} />;
    case 'link':
      return <Link2 className={className} />;
    default:
      return <File className={className} />;
  }
}

export function categoryLabel(category: FileCategory): string {
  switch (category) {
    case 'pdf':
      return 'PDF';
    case 'slides':
      return 'Slides';
    case 'document':
      return 'Document';
    case 'code':
      return 'Code';
    case 'image':
      return 'Image';
    case 'spreadsheet':
      return 'Sheet';
    case 'archive':
      return 'Archive';
    case 'link':
      return 'Link';
    default:
      return 'File';
  }
}
