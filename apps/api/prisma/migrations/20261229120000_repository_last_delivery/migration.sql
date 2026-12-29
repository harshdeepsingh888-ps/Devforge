-- When GitHub last reached the repository's webhook. Empty until it does.
ALTER TABLE "Repository" ADD COLUMN "lastDeliveryAt" TIMESTAMP(3);
