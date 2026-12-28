-- El depósito de una reserva se entrega como vale de crédito (VAL-XXXXXXXX): al cobrar la mesa, el cajero lo usa como forma de pago.
-- Solo se guarda el código en la reserva; el saldo y el uso viven en vales_credito (ya existente).
ALTER TABLE disco_reservas ADD COLUMN vale_codigo VARCHAR(20);
