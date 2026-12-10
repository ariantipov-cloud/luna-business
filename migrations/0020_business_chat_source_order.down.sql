ALTER TABLE business_chat_ai_message_order ADD CONSTRAINT source_order_rollback_empty CHECK (false);
DROP TABLE business_chat_ai_message_order;
