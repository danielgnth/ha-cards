connection.subscribeMessage(cb, { type: "subscribe_entities" }); // expect
connection.sendMessagePromise({ type: "get_states" }); // expect
subscribeEntities(connection, cb); // expect
getEntityStatesStore(connection); // expect
const a = this.hass.states["light.a"]; // expect
const b = hass.states; // expect

connection.subscribeMessage(cb, { type: "subscribe_entities", entity_ids: ids });
connection.subscribeMessage(cb, { type: "subscribe_entities", entity_ids });
connection.sendMessagePromise({ type: "room_panels/list_rooms" });
const c = store.states;
