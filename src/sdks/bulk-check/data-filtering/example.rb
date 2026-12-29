document_ids = %w[document-1 document-2 document-3]
permitted_ids = permit.filter_objects('john@permit.io', 'read', document_ids) do |id|
  { type: 'document', key: id }
end
