-- CreateTable
CREATE TABLE "user_avatars" (
    "user_id" UUID NOT NULL,
    "mime" VARCHAR(16) NOT NULL,
    "bytes" BYTEA NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_avatars_pkey" PRIMARY KEY ("user_id")
);

-- AddForeignKey
ALTER TABLE "user_avatars" ADD CONSTRAINT "user_avatars_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Integrity constraints
ALTER TABLE "user_avatars"
  ADD CONSTRAINT "user_avatars_mime_valid_check" CHECK ("mime" IN ('image/jpeg', 'image/png', 'image/webp')),
  ADD CONSTRAINT "user_avatars_bytes_size_check" CHECK (octet_length("bytes") BETWEEN 1 AND 307200),
  ADD CONSTRAINT "user_avatars_version_positive_check" CHECK ("version" >= 1);

-- Grant runtime application role permissions
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cfp_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON "user_avatars" TO cfp_app;
  END IF;
END
$$;
