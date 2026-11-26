export interface MessageRequestDataMap {
  invokeMethod: {
    fn: string;

    objectId?: number;

    params: SerializedValue[];

    returnHandle?: boolean;
  };

  registerEvent: { objectId?: number };

  release: { dispose?: boolean; objectId?: number };

  unregisterEvent: { objectId?: number };
}

export interface MessageResponseDataMap {
  dispatchEvent: { event: unknown; objectId?: number };

  invokeMethod: { error?: RemoteErrorData; result?: unknown };

  registerEvent: undefined;

  release: undefined;

  unregisterEvent: undefined;
}

export interface RemoteErrorData {
  message: string;

  stack?: string;
}

export type RequestMessage = Message<MessageRequestDataMap>;

export type ResponseMessage = Message<MessageResponseDataMap>;

export type SerializedValue =
  | boolean
  | null
  | number
  | SerializedValue[]
  | string
  | undefined
  | VSCodeHandleObject
  | { [key: string]: SerializedValue };

export interface VSCodeHandleObject {
  __vscodeHandle: "eventEmitter" | true;

  objectId: number;
}

interface Message<Map extends object, K extends keyof Map = keyof Map> {
  data: Map[K];

  id?: number;

  op: K;
}
