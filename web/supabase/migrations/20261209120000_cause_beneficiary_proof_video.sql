-- Owner decision 9 Dec 2026: a beneficiary proof may also be one video (MP4, WebM or QuickTime, 50 MB at most), like
-- the cause's own video. The bucket stays private: only its size limit and allowed types widen. A photo proof is still
-- re-encoded to JPEG on the server; a video is kept as uploaded (lib/server/causeV1Drafts.ts).
update storage.buckets
set file_size_limit = 52428800,
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'application/pdf',
      'video/mp4', 'video/webm', 'video/quicktime']
where id = 'cause-campaign-v1-beneficiary-proof' and not public;

do $$ begin
  if not exists (select 1 from storage.buckets
      where id = 'cause-campaign-v1-beneficiary-proof' and not public and file_size_limit = 52428800) then
    raise exception 'cause-campaign-v1-beneficiary-proof must exist, stay private and allow 50 MB.';
  end if;
end $$;
