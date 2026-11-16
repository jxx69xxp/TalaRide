-- Cap receipt uploads: images only, at most 10 MB each (limits Storage cost abuse).
update storage.buckets
set file_size_limit = 10485760,
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/heic']
where id = 'attachments';
