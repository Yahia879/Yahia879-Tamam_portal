-- Add 'improvement' ticket type to support_tickets while keeping existing values intact
ALTER TABLE `support_tickets`
  MODIFY COLUMN `ticketType` ENUM('technical_issue', 'improvement', 'suggestion') NOT NULL;
